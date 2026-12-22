-- #506, #508: writes the promised dates and the customer's time answer onto a new order, in the placement transaction.
-- p_schedule: {"choice": "asap"} or {"choice": "date", "date": "2026-12-24", "slot_id": "<uuid>"}; NULL from a caller
-- that does not ask yet stores the window without an answer.
--   OR020 the day is more than 30 days ahead. OR022 the slot is full.
--   OR021 the day is too early or closed, or the slot is missing, not the store's, of the other kind, or has started.
-- Internal: only the two placement functions call it. Function only: no data changes.
-- Rollback: supabase/rollbacks/20261223090400_apply_order_schedule.down.sql
CREATE FUNCTION public.apply_order_schedule(p_order uuid, p_schedule jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_choice text := p_schedule->>'choice';
  v_order record;
  v_window record;
  v_now timestamp;
  v_day date;
  v_slot record;
BEGIN
  SELECT o.store_id, o.delivery_method_id, o.is_pickup, o.created_at INTO v_order
  FROM public.orders AS o WHERE o.id = p_order;
  SELECT * INTO v_window
  FROM public.compute_delivery_window(v_order.store_id, v_order.delivery_method_id, v_order.created_at);

  IF v_choice IS NULL OR v_choice = 'asap' THEN
    UPDATE public.orders AS o
    SET delivery_time_choice = v_choice, promised_from = v_window.promised_from, promised_to = v_window.promised_to
    WHERE o.id = p_order;
    RETURN;
  END IF;
  IF v_choice <> 'date' OR COALESCE(p_schedule->>'date', '') !~ '^\d{4}-\d{2}-\d{2}$' THEN
    RAISE EXCEPTION 'The time answer is asap or a date' USING ERRCODE = '22023';
  END IF;

  v_day := (p_schedule->>'date')::date;
  v_now := v_order.created_at AT TIME ZONE 'Asia/Baku';
  IF v_day > v_now::date + 30 THEN
    RAISE EXCEPTION 'The day is more than 30 days ahead' USING ERRCODE = 'OR020';
  END IF;
  IF v_window.earliest IS NULL OR v_day < v_window.earliest
     OR NOT public.is_delivery_working_day(v_order.store_id, v_day) THEN
    RAISE EXCEPTION 'The day cannot be chosen: %', v_day USING ERRCODE = 'OR021';
  END IF;

  IF EXISTS (SELECT 1 FROM public.delivery_slots AS s
             WHERE s.store_id = v_order.store_id AND s.is_pickup = v_order.is_pickup) THEN
    -- The row lock makes a second order for the slot wait and count again. It is the last lock of a placement
    -- (after the coupon and the variants), so two placements cannot wait for each other.
    SELECT s.id, s.start_time, s.end_time, s.capacity INTO v_slot
    FROM public.delivery_slots AS s
    WHERE s.id::text = p_schedule->>'slot_id' AND s.store_id = v_order.store_id AND s.is_pickup = v_order.is_pickup
    FOR UPDATE;
    IF NOT FOUND OR (v_day = v_now::date AND v_slot.start_time <= v_now::time) THEN
      RAISE EXCEPTION 'The hours cannot be chosen' USING ERRCODE = 'OR021';
    END IF;
    IF public.delivery_slot_taken(v_order.store_id, v_slot.id, v_day) >= v_slot.capacity THEN
      RAISE EXCEPTION 'The hours are full' USING ERRCODE = 'OR022';
    END IF;
    UPDATE public.orders AS o
    SET delivery_time_choice = 'date', promised_from = v_day, promised_to = v_day,
        delivery_slot_id = v_slot.id, delivery_slot_start = v_slot.start_time, delivery_slot_end = v_slot.end_time
    WHERE o.id = p_order;
  ELSE
    UPDATE public.orders AS o
    SET delivery_time_choice = 'date', promised_from = v_day, promised_to = v_day
    WHERE o.id = p_order;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_order_schedule(uuid, jsonb) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.apply_order_schedule(uuid, jsonb) TO service_role;
