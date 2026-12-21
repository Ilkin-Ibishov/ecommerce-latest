-- #539 F3 (rbac-v1.md §9.3, §10.2, §4.3, Appendix B rows 1, 12, 14, 42, 43, 53, 65; S29, S41, S43): the cash box
-- functions check permissions instead of cash_box_role. The state needs counter.view and shows full totals only
-- with money.view (blind count otherwise). A close by someone without money.manage that is more than 5 AZN off
-- waits for approval (needs_owner); approve_cash_close needs money.manage (RB001 instead of ST127 for the role).
-- Starting the box needs money.manage, a reversal money.out. p_taken_by eligibility (owner or seller) is unchanged.
-- Each body is copied from its latest definition (named per function); only the role checks change. Signatures,
-- SECURITY DEFINER/INVOKER, search_path and grants are unchanged (CREATE OR REPLACE keeps grants). A pure refusal is
-- now RB001 (403 missing_permission, from require_permission); outcome branches keep their codes. Every function that
-- checks a permission carries COMMENT 'perm:<expr>' (registry RPC_PERMISSIONS, §9.1). No rows change, so this applies
-- to an empty database and to one with data.
-- Rollback: supabase/rollbacks/20261221110100_rbac_cash_box_functions.down.sql

-- cash_box_state: source 20261215150600_s7_cash_box_functions.sql.
CREATE OR REPLACE FUNCTION public.cash_box_state(p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_role text := public.require_permission(p_session_user, ARRAY['counter.view']);
  v_state jsonb := public.cash_box_expected(v_store);
  v_counts jsonb;
BEGIN
  IF NOT (v_state ->> 'started')::boolean THEN
    RETURN jsonb_build_object('started', false, 'role', v_role);
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', c.id, 'counts', c.counts, 'counted_amount', c.counted_amount, 'expected_amount', c.expected_amount,
      'difference', c.counted_amount - c.expected_amount, 'created_at', c.created_at) ORDER BY c.created_at, c.id), '[]')
    INTO v_counts
  FROM public.cash_counts c
  WHERE c.period_close_id = (v_state ->> 'period_close_id')::uuid AND c.counted_by = p_session_user;
  IF NOT public.has_permission(p_session_user, 'money.view') THEN
    -- A blind count: the seller learns expected cash only from their own count.
    RETURN jsonb_build_object('started', true, 'role', v_role, 'period_close_id', v_state -> 'period_close_id',
      'since', v_state -> 'since', 'my_counts', v_counts);
  END IF;
  RETURN v_state || jsonb_build_object('role', v_role, 'my_counts', v_counts,
    'closes_waiting', (SELECT count(*) FROM public.cash_closes c
                       WHERE c.store_id = v_store AND c.needs_owner AND c.approved_at IS NULL),
    'handovers_waiting', (SELECT count(*) FROM public.courier_handovers h
                          WHERE h.store_id = v_store AND h.status = 'waiting_owner'));
END;
$function$;
COMMENT ON FUNCTION public.cash_box_state(uuid) IS 'perm:counter.view';

-- record_cash_count: source 20261215150600_s7_cash_box_functions.sql.
CREATE OR REPLACE FUNCTION public.record_cash_count(p_counts jsonb, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_amount numeric;
  v_state jsonb;
  v_row public.cash_counts%ROWTYPE;
  v_normal jsonb;
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['counter.manage']);
  v_amount := public.cash_count_amount(p_counts);
  -- Keep only the denominations counted, as whole numbers.
  SELECT COALESCE(jsonb_object_agg(t.key, (t.value #>> '{}')::numeric::integer), '{}'::jsonb) INTO v_normal
  FROM jsonb_each(p_counts) t WHERE (t.value #>> '{}')::numeric > 0;
  PERFORM public.cash_box_lock(v_store);
  v_state := public.cash_box_expected(v_store);
  IF NOT (v_state ->> 'started')::boolean THEN
    RAISE EXCEPTION 'The cash box is not started yet' USING ERRCODE = 'ST121';
  END IF;
  -- clock_timestamp: two counts in one transaction still keep their order.
  INSERT INTO public.cash_counts (store_id, period_close_id, counts, counted_amount, expected_amount, counted_by,
    created_at)
  VALUES (v_store, (v_state ->> 'period_close_id')::uuid, v_normal, v_amount, (v_state ->> 'expected')::numeric,
    p_session_user, clock_timestamp())
  RETURNING * INTO v_row;
  RETURN jsonb_build_object('id', v_row.id, 'period_close_id', v_row.period_close_id, 'counts', v_row.counts,
    'counted_amount', v_row.counted_amount, 'expected_amount', v_row.expected_amount,
    'difference', v_row.counted_amount - v_row.expected_amount, 'created_at', v_row.created_at,
    'counts_in_period', (SELECT count(*) FROM public.cash_counts c
                         WHERE c.period_close_id = v_row.period_close_id AND c.counted_by = p_session_user));
END;
$function$;
COMMENT ON FUNCTION public.record_cash_count(jsonb, uuid) IS 'perm:counter.manage';

-- close_cash_box: source 20261215150600_s7_cash_box_functions.sql.
CREATE OR REPLACE FUNCTION public.close_cash_box(p_period_close_id uuid, p_kept_amount numeric, p_taken_by uuid, p_reason text, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_role text;
  v_state jsonb;
  v_count public.cash_counts%ROWTYPE;
  v_first public.cash_counts%ROWTYPE;
  v_n integer;
  v_expected numeric;
  v_diff numeric;
  v_taken numeric;
  v_row public.cash_closes%ROWTYPE;
BEGIN
  v_role := public.require_permission(p_session_user, ARRAY['counter.manage']);
  PERFORM public.cash_box_lock(v_store);
  v_state := public.cash_box_expected(v_store);
  IF NOT (v_state ->> 'started')::boolean THEN
    RAISE EXCEPTION 'The cash box is not started yet' USING ERRCODE = 'ST121';
  END IF;
  IF p_period_close_id IS DISTINCT FROM (v_state ->> 'period_close_id')::uuid THEN
    RAISE EXCEPTION 'This period was closed meanwhile' USING ERRCODE = 'ST128';
  END IF;
  SELECT c.* INTO v_count FROM public.cash_counts c
  WHERE c.period_close_id = p_period_close_id AND c.counted_by = p_session_user
  ORDER BY c.created_at DESC, c.id DESC LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Count the cash before closing' USING ERRCODE = 'ST123';
  END IF;
  SELECT count(*) INTO v_n FROM public.cash_counts c
  WHERE c.period_close_id = p_period_close_id AND c.counted_by = p_session_user;
  SELECT c.* INTO v_first FROM public.cash_counts c
  WHERE c.period_close_id = p_period_close_id AND c.counted_by = p_session_user
  ORDER BY c.created_at, c.id LIMIT 1;
  v_expected := (v_state ->> 'expected')::numeric;
  v_diff := v_count.counted_amount - v_expected;
  IF v_diff <> 0 AND v_n < 2 THEN
    RAISE EXCEPTION 'The count differs from expected cash: count again' USING ERRCODE = 'ST123';
  END IF;
  IF v_diff <> 0 AND COALESCE(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'A difference needs a reason' USING ERRCODE = 'ST124';
  END IF;
  IF p_kept_amount IS NULL OR p_kept_amount < 0 OR p_kept_amount > v_count.counted_amount
     OR p_kept_amount <> round(p_kept_amount, 2) THEN
    RAISE EXCEPTION 'The amount kept must be from 0 to the counted %', v_count.counted_amount USING ERRCODE = 'ST125';
  END IF;
  v_taken := v_count.counted_amount - p_kept_amount;
  IF v_taken > 0 AND (p_taken_by IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.users u WHERE u.id = p_taken_by AND u.store_id = v_store AND u.role IN ('admin', 'staff'))) THEN
    RAISE EXCEPTION 'Name the owner or seller who took the rest' USING ERRCODE = 'ST126';
  END IF;
  -- A seller's close goes to the owner when the last count or the first one was more than 5 AZN off: a recount
  -- that matches only after the seller saw the gap still reaches the owner.
  INSERT INTO public.cash_closes (store_id, kind, prev_close_id, count_id, opening_amount, expected_amount,
    counted_amount, difference, first_difference, kept_amount, taken_out_amount, taken_by, reason, totals, closed_by,
    needs_owner)
  VALUES (v_store, 'close', p_period_close_id, v_count.id, (v_state ->> 'opening')::numeric, v_expected,
    v_count.counted_amount, v_diff, v_first.counted_amount - v_first.expected_amount, p_kept_amount, v_taken,
    CASE WHEN v_taken > 0 THEN p_taken_by END, NULLIF(trim(p_reason), ''), v_state -> 'totals', p_session_user,
    NOT public.has_permission(p_session_user, 'money.manage') AND (abs(v_diff) > 5 OR abs(v_first.counted_amount - v_first.expected_amount) > 5))
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row) || jsonb_build_object('period', v_state -> 'period');
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'This period was closed meanwhile' USING ERRCODE = 'ST128';
END;
$function$;
COMMENT ON FUNCTION public.close_cash_box(uuid, numeric, uuid, text, uuid) IS 'perm:counter.manage';

-- approve_cash_close: source 20261215150600_s7_cash_box_functions.sql.
CREATE OR REPLACE FUNCTION public.approve_cash_close(p_close_id uuid, p_note text, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_role text;
  v_row public.cash_closes%ROWTYPE;
BEGIN
  PERFORM public.assert_row_in_store('cash_closes', p_close_id);
  v_role := public.require_permission(p_session_user, ARRAY['money.manage']);
  SELECT c.* INTO v_row FROM public.cash_closes c
  WHERE c.id = p_close_id AND c.store_id = public.default_store_id() FOR UPDATE;
  IF NOT FOUND OR NOT v_row.needs_owner OR v_row.approved_at IS NOT NULL THEN
    RAISE EXCEPTION 'This close is not waiting for the owner' USING ERRCODE = 'ST127';
  END IF;
  IF p_note IS NOT NULL AND char_length(p_note) > 500 THEN
    RAISE EXCEPTION 'A note is at most 500 characters' USING ERRCODE = 'ST127';
  END IF;
  UPDATE public.cash_closes SET approved_by = p_session_user, approved_at = now(), approval_note = NULLIF(trim(p_note), '')
  WHERE id = p_close_id
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;
COMMENT ON FUNCTION public.approve_cash_close(uuid, text, uuid) IS 'perm:money.manage';

-- start_cash_box: source 20261215150600_s7_cash_box_functions.sql.
CREATE OR REPLACE FUNCTION public.start_cash_box(p_counts jsonb, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_amount numeric;
  v_row public.cash_closes%ROWTYPE;
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['money.manage']);
  v_amount := public.cash_count_amount(p_counts);
  PERFORM public.cash_box_lock(v_store);
  IF EXISTS (SELECT 1 FROM public.cash_closes c WHERE c.store_id = v_store) THEN
    RAISE EXCEPTION 'The cash box is already started' USING ERRCODE = 'ST121';
  END IF;
  INSERT INTO public.cash_closes (store_id, kind, opening_amount, expected_amount, counted_amount, difference,
    kept_amount, taken_out_amount, totals, closed_by)
  VALUES (v_store, 'start', v_amount, v_amount, v_amount, 0, v_amount, 0, public.cash_box_totals(v_store),
    p_session_user)
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;
COMMENT ON FUNCTION public.start_cash_box(jsonb, uuid) IS 'perm:money.manage';

-- record_cash_movement: source 20261215150700_s7_cash_movement_functions.sql.
CREATE OR REPLACE FUNCTION public.record_cash_movement(p_kind text, p_amount numeric, p_reason text, p_person_id uuid, p_reservation_id uuid, p_client_key uuid, p_session_user uuid)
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
  PERFORM public.require_permission(p_session_user, ARRAY['counter.manage']);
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
COMMENT ON FUNCTION public.record_cash_movement(text, numeric, text, uuid, uuid, uuid, uuid) IS 'perm:counter.manage';

-- reverse_cash_movement: source 20261215150700_s7_cash_movement_functions.sql.
CREATE OR REPLACE FUNCTION public.reverse_cash_movement(p_id uuid, p_reason text, p_session_user uuid)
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
  PERFORM public.require_permission(p_session_user, ARRAY['money.out']);
  PERFORM public.assert_row_in_store('cash_movements', p_id);
  IF COALESCE(trim(p_reason), '') = '' OR char_length(p_reason) > 500 THEN
    RAISE EXCEPTION 'A reversal needs a reason of at most 500 characters' USING ERRCODE = 'ST140';
  END IF;
  PERFORM public.cash_box_lock(v_store);
  SELECT m.* INTO v_orig FROM public.cash_movements m WHERE m.id = p_id AND m.store_id = v_store;
  IF NOT FOUND OR v_orig.kind = 'reversal'
     OR EXISTS (SELECT 1 FROM public.cash_movements r WHERE r.reverses_id = p_id) THEN
    RAISE EXCEPTION 'This movement cannot be reversed' USING ERRCODE = 'ST140';
  END IF;
  INSERT INTO public.cash_movements (store_id, kind, amount, reason, reverses_id, actor_id)
  VALUES (v_store, 'reversal', v_orig.amount, trim(p_reason), p_id, p_session_user)
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;
COMMENT ON FUNCTION public.reverse_cash_movement(uuid, text, uuid) IS 'perm:money.out';
