-- #496: the steps around a failed delivery attempt, each in one transaction.
-- delivery_max_attempts: the store setting delivery_max_attempts (1 to 99), 3 when unset (BR-15).
-- record_delivery_attempt: a shipped order the customer did not take. The courier carrying it, a seller or the owner
--   records the reason (a note for "other") and, if agreed, the next day (today to 30 days ahead, BR-02); the attempt row
--   and the move to delivery_failed happen together. No stock moves: the goods are with whoever carries them.
-- redeliver_order: a failed order goes back to ready_for_dispatch, optionally with a new day. Once the attempts reach
--   the store's limit only the owner may send it again (DL033). A service or post order needs a new hand-over, so its
--   service and tracking are cleared (each trip is recorded when handed over, #495).
-- cancel_failed_delivery: the owner cancels a failed order and says who caused it (Q-11). The customer caused it: the
--   delivery fee they paid by transfer is kept and the rest is to be refunded. The shop caused it: everything paid is to
--   be refunded. What the shop paid a service stays its cost either way. The goods come back as with any cancel.
-- guard_delivery_steps (DL032): these three moves happen only through the functions above, so none is left without its
--   record (an attempt, a limit check, a cancel record).
CREATE FUNCTION public.delivery_max_attempts(p_store_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT COALESCE((SELECT CASE WHEN ss.value ~ '^[1-9][0-9]?$' THEN ss.value::integer END FROM public.store_settings AS ss
                   WHERE ss.store_id = p_store_id AND ss.key = 'delivery_max_attempts'), 3)
$function$;

REVOKE ALL ON FUNCTION public.delivery_max_attempts(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delivery_max_attempts(uuid) TO service_role, store_api;

CREATE FUNCTION public.guard_delivery_steps()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status
     AND (NEW.status = 'delivery_failed'::public.order_status OR OLD.status = 'delivery_failed'::public.order_status)
     AND current_setting('app.delivery_step_order', true) IS DISTINCT FROM NEW.id::text THEN
    RAISE EXCEPTION 'A failed attempt, a redelivery and a cancel after a failed attempt each go through their own step'
      USING ERRCODE = 'DL032';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_delivery_steps() FROM PUBLIC, anon, authenticated, store_api;

CREATE TRIGGER trg_orders_delivery_steps_guard BEFORE UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_delivery_steps();

CREATE FUNCTION public.record_delivery_attempt(p_order uuid, p_reason text, p_actor uuid, p_note text DEFAULT NULL, p_next_date date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_role text;
  v_no integer;
  v_note text := NULLIF(btrim(p_note), '');
  v_today date := (now() AT TIME ZONE 'Asia/Baku')::date;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  SELECT o.id, o.store_id, o.status, o.courier_id INTO v_order FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;
  SELECT u.role INTO v_role FROM public.users AS u WHERE u.id = p_actor AND u.store_id = v_order.store_id;
  -- The courier carrying the order, a seller or the owner. Another courier is told it is not their delivery.
  IF v_role = 'courier' THEN
    IF v_order.courier_id IS DISTINCT FROM p_actor THEN
      RAISE EXCEPTION 'Not your delivery: %', p_order USING ERRCODE = 'DL030';
    END IF;
  ELSIF v_role IS NULL OR v_role NOT IN ('admin', 'staff') THEN
    RAISE EXCEPTION 'Only the courier, a seller or the owner records a delivery attempt' USING ERRCODE = 'DL037';
  END IF;
  IF v_order.status <> 'shipped'::public.order_status THEN
    RAISE EXCEPTION 'Order % is not on its way', p_order USING ERRCODE = 'DL034';
  END IF;
  IF p_reason IS NULL OR p_reason NOT IN ('not_home', 'no_answer', 'wrong_address', 'customer_rescheduled', 'other')
     OR (p_reason = 'other' AND v_note IS NULL) OR char_length(COALESCE(v_note, '')) > 500 THEN
    RAISE EXCEPTION 'Choose a reason; "other" needs a note of at most 500 characters' USING ERRCODE = 'DL035';
  END IF;
  IF p_next_date IS NOT NULL AND (p_next_date < v_today OR p_next_date > v_today + 30) THEN
    RAISE EXCEPTION 'The next day is today or up to 30 days ahead' USING ERRCODE = 'DL036';
  END IF;
  SELECT COALESCE(max(a.attempt_no), 0) + 1 INTO v_no FROM public.order_delivery_attempts AS a WHERE a.order_id = p_order;
  INSERT INTO public.order_delivery_attempts (store_id, order_id, attempt_no, reason, note, next_delivery_date, actor_id)
  VALUES (v_order.store_id, p_order, v_no, p_reason, v_note, p_next_date, p_actor);
  UPDATE public.orders AS o SET next_delivery_date = p_next_date WHERE o.id = p_order;
  PERFORM set_config('app.delivery_step_order', p_order::text, true);
  PERFORM public.set_order_status(p_order, 'delivery_failed'::public.order_status, p_actor, NULL);
  PERFORM set_config('app.delivery_step_order', '', true);
  RETURN jsonb_build_object('attempt_no', v_no, 'max_attempts', public.delivery_max_attempts(v_order.store_id));
END;
$function$;

REVOKE ALL ON FUNCTION public.record_delivery_attempt(uuid, text, uuid, text, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_delivery_attempt(uuid, text, uuid, text, date) TO service_role, store_api;

CREATE FUNCTION public.redeliver_order(p_order uuid, p_actor uuid, p_next_date date DEFAULT NULL)
RETURNS TABLE(old_status text, new_status text, delivery_fee_azn numeric, total_azn numeric, restocked_count integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_role text;
  v_tries integer;
  v_today date := (now() AT TIME ZONE 'Asia/Baku')::date;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  SELECT o.id, o.store_id, o.status, o.delivery_kind INTO v_order FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;
  SELECT u.role INTO v_role FROM public.users AS u WHERE u.id = p_actor AND u.store_id = v_order.store_id;
  IF v_role IS NULL OR v_role NOT IN ('admin', 'staff') THEN
    RAISE EXCEPTION 'Only a seller or the owner sends a failed order again' USING ERRCODE = 'DL037';
  END IF;
  IF v_order.status <> 'delivery_failed'::public.order_status THEN
    RAISE EXCEPTION 'Order % has no failed attempt to retry', p_order USING ERRCODE = 'DL034';
  END IF;
  -- BR-15: after the store's limit of attempts only the owner sends it again. Nothing cancels by itself.
  SELECT count(*) INTO v_tries FROM public.order_delivery_attempts AS a WHERE a.order_id = p_order;
  IF v_tries >= public.delivery_max_attempts(v_order.store_id) AND v_role <> 'admin' THEN
    RAISE EXCEPTION 'After % attempts only the owner sends the order again', v_tries USING ERRCODE = 'DL033';
  END IF;
  IF p_next_date IS NOT NULL AND (p_next_date < v_today OR p_next_date > v_today + 30) THEN
    RAISE EXCEPTION 'The next day is today or up to 30 days ahead' USING ERRCODE = 'DL036';
  END IF;
  UPDATE public.orders AS o
  SET next_delivery_date = COALESCE(p_next_date, o.next_delivery_date),
      carrier_name = CASE WHEN v_order.delivery_kind IN ('external', 'post') THEN NULL ELSE o.carrier_name END,
      tracking_ref = CASE WHEN v_order.delivery_kind IN ('external', 'post') THEN NULL ELSE o.tracking_ref END
  WHERE o.id = p_order;
  PERFORM set_config('app.delivery_step_order', p_order::text, true);
  RETURN QUERY SELECT * FROM public.set_order_status(p_order, 'ready_for_dispatch'::public.order_status, p_actor, NULL);
  PERFORM set_config('app.delivery_step_order', '', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.redeliver_order(uuid, uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redeliver_order(uuid, uuid, date) TO service_role, store_api;

CREATE FUNCTION public.cancel_failed_delivery(p_order uuid, p_fault text, p_actor uuid, p_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_paid numeric;
  v_kept numeric;
  v_reason text := NULLIF(btrim(p_reason), '');
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  SELECT o.id, o.store_id, o.status, o.delivery_fee_azn INTO v_order FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users AS u WHERE u.id = p_actor AND u.store_id = v_order.store_id AND u.role = 'admin') THEN
    RAISE EXCEPTION 'Only the owner cancels an order' USING ERRCODE = 'DL037';
  END IF;
  IF v_order.status <> 'delivery_failed'::public.order_status THEN
    RAISE EXCEPTION 'Order % has no failed attempt', p_order USING ERRCODE = 'DL034';
  END IF;
  IF p_fault IS NULL OR p_fault NOT IN ('customer', 'shop') OR char_length(COALESCE(v_reason, '')) > 500 THEN
    RAISE EXCEPTION 'Say who caused it, the customer or the shop; a reason is at most 500 characters' USING ERRCODE = 'DL035';
  END IF;
  -- Q-11: what the customer paid by transfer; the fee is kept only when they caused it and only up to what they paid.
  SELECT m.paid_by_transfer INTO v_paid FROM public.order_marks AS m WHERE m.order_id = p_order;
  v_paid := COALESCE(v_paid, 0);
  v_kept := CASE WHEN p_fault = 'customer' THEN LEAST(COALESCE(v_order.delivery_fee_azn, 0), v_paid) ELSE 0 END;
  INSERT INTO public.order_failed_cancels (store_id, order_id, fault, paid_by_transfer, kept_fee, refund_due, reason, actor_id)
  VALUES (v_order.store_id, p_order, p_fault, v_paid, v_kept, v_paid - v_kept, v_reason, p_actor);
  PERFORM set_config('app.delivery_step_order', p_order::text, true);
  PERFORM public.set_order_status(p_order, 'cancelled'::public.order_status, p_actor, NULL);
  PERFORM set_config('app.delivery_step_order', '', true);
  RETURN jsonb_build_object('fault', p_fault, 'paid_by_transfer', v_paid, 'kept_fee', v_kept, 'refund_due', v_paid - v_kept);
END;
$function$;

REVOKE ALL ON FUNCTION public.cancel_failed_delivery(uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_failed_delivery(uuid, text, uuid, text) TO service_role, store_api;
