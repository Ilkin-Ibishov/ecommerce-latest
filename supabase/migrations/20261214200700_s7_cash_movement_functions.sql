-- S7 till close (design note §3, rules §6 "non-sale cash movements"): the hand-typed money in and out of the box.
--   record_cash_movement: a top-up, an owner take-out or a deposit handed back, by the owner or a seller, with an
--     amount above 0 (two decimals), a reason and the store user who gave or took the money (ST129). A deposit
--     refund names its hold, which must be released or expired (an active hold can still be picked up, and pick-up
--     credits everything paid on it; rules §6), and pays back at most what was paid on it in cash (deposits
--     from before S7 have no method and count as cash) less earlier refunds (ST129). A client key already recorded
--     returns that movement instead of a second one (ST129 when the key was used for different details).
--   reverse_cash_movement: the owner undoes a mistaken movement with a reason; a reversal is never reversed and a
--     movement is reversed once (ST130).
-- Both take the cash-box lock. New functions only: the same on an empty database and on one with rows.

CREATE FUNCTION public.record_cash_movement(
  p_kind text, p_amount numeric, p_reason text, p_person_id uuid, p_reservation_id uuid, p_client_key uuid,
  p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_prev public.cash_movements%ROWTYPE;
  v_row public.cash_movements%ROWTYPE;
  v_res public.reservations%ROWTYPE;
  v_room numeric;
BEGIN
  PERFORM public.cash_box_role(p_session_user, ARRAY['admin', 'staff']);
  IF p_kind IS NULL OR p_kind NOT IN ('top_up', 'owner_take_out', 'deposit_refund') THEN
    RAISE EXCEPTION 'Unknown cash movement %', p_kind USING ERRCODE = 'ST129';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) OR p_amount > 9999999999 THEN
    RAISE EXCEPTION 'An amount must be above 0 with at most two decimals' USING ERRCODE = 'ST129';
  END IF;
  IF COALESCE(trim(p_reason), '') = '' OR char_length(p_reason) > 500 THEN
    RAISE EXCEPTION 'A cash movement needs a reason of at most 500 characters' USING ERRCODE = 'ST129';
  END IF;
  IF p_person_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.users u WHERE u.id = p_person_id AND u.store_id = v_store) THEN
    RAISE EXCEPTION 'Name the person who gave or took the money' USING ERRCODE = 'ST129';
  END IF;
  IF (p_kind = 'deposit_refund') <> (p_reservation_id IS NOT NULL) THEN
    RAISE EXCEPTION 'A deposit refund, and only a deposit refund, names its hold' USING ERRCODE = 'ST129';
  END IF;
  PERFORM public.cash_box_lock(v_store);
  IF NOT (public.cash_box_expected(v_store) ->> 'started')::boolean THEN
    RAISE EXCEPTION 'The cash box is not started yet' USING ERRCODE = 'ST121';
  END IF;
  IF p_client_key IS NOT NULL THEN
    SELECT m.* INTO v_prev FROM public.cash_movements m WHERE m.store_id = v_store AND m.client_key = p_client_key;
    IF FOUND THEN
      IF v_prev.kind <> p_kind OR v_prev.amount <> p_amount OR v_prev.person_id <> p_person_id
         OR v_prev.reason <> trim(p_reason) OR v_prev.reservation_id IS DISTINCT FROM p_reservation_id THEN
        RAISE EXCEPTION 'This request key was used for another movement' USING ERRCODE = 'ST129';
      END IF;
      RETURN to_jsonb(v_prev) || jsonb_build_object('replayed', true);
    END IF;
  END IF;
  IF p_kind = 'deposit_refund' THEN
    PERFORM public.assert_row_in_store('reservations', p_reservation_id);
    SELECT r.* INTO v_res FROM public.reservations r
    WHERE r.id = p_reservation_id AND r.store_id = v_store FOR UPDATE;
    IF NOT FOUND OR v_res.status NOT IN ('released', 'expired') THEN
      RAISE EXCEPTION 'Release the hold before paying its deposit back' USING ERRCODE = 'ST129';
    END IF;
    v_room := v_res.paid_amount
      - (SELECT COALESCE(sum(p.amount), 0) FROM public.reservation_payments p
         WHERE p.reservation_id = p_reservation_id AND p.method <> 'cash')
      - (SELECT COALESCE(sum(m.amount), 0) FROM public.cash_movements m
         WHERE m.reservation_id = p_reservation_id AND m.kind = 'deposit_refund'
           AND NOT EXISTS (SELECT 1 FROM public.cash_movements r2 WHERE r2.reverses_id = m.id));
    IF p_amount > v_room THEN
      RAISE EXCEPTION 'At most % of this deposit was paid in cash and not paid back', GREATEST(v_room, 0)
        USING ERRCODE = 'ST129';
    END IF;
  END IF;
  INSERT INTO public.cash_movements (store_id, kind, amount, reason, person_id, reservation_id, actor_id, client_key)
  VALUES (v_store, p_kind, p_amount, trim(p_reason), p_person_id, p_reservation_id, p_session_user, p_client_key)
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;
REVOKE ALL ON FUNCTION public.record_cash_movement(text, numeric, text, uuid, uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.record_cash_movement(text, numeric, text, uuid, uuid, uuid, uuid) TO service_role;

CREATE FUNCTION public.reverse_cash_movement(p_id uuid, p_reason text, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_orig public.cash_movements%ROWTYPE;
  v_row public.cash_movements%ROWTYPE;
BEGIN
  PERFORM public.cash_box_role(p_session_user, ARRAY['admin']);
  PERFORM public.assert_row_in_store('cash_movements', p_id);
  IF COALESCE(trim(p_reason), '') = '' OR char_length(p_reason) > 500 THEN
    RAISE EXCEPTION 'A reversal needs a reason of at most 500 characters' USING ERRCODE = 'ST130';
  END IF;
  PERFORM public.cash_box_lock(v_store);
  SELECT m.* INTO v_orig FROM public.cash_movements m WHERE m.id = p_id AND m.store_id = v_store;
  IF NOT FOUND OR v_orig.kind = 'reversal'
     OR EXISTS (SELECT 1 FROM public.cash_movements r WHERE r.reverses_id = p_id) THEN
    RAISE EXCEPTION 'This movement cannot be reversed' USING ERRCODE = 'ST130';
  END IF;
  INSERT INTO public.cash_movements (store_id, kind, amount, reason, reverses_id, actor_id)
  VALUES (v_store, 'reversal', v_orig.amount, trim(p_reason), p_id, p_session_user)
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;
REVOKE ALL ON FUNCTION public.reverse_cash_movement(uuid, text, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.reverse_cash_movement(uuid, text, uuid) TO service_role;
