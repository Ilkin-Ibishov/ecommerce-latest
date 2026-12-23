-- #614: set or change an order's agreed delivery (or pickup) window (day + optional from/to hours).
--   Editable until shipped for delivery orders, and until delivered for pickup orders.
--   Replaces promised_from and promised_to with the agreed day, sets delivery_time_choice = 'date',
--   copies the hours onto delivery_slot_start/delivery_slot_end, keeps delivery_slot_id when hours match
--   one of the store's slots of the same kind (otherwise clears it), and logs old/new values in order_window_changes.
--   Days follow Asia/Baku; past days and start >= end are refused.
--   Error codes:
--     ST054 actor missing
--     ST050 order not found
--     OR023 window closed for this status
--     OR024 invalid day (past or null) or invalid hours (half pair or start >= end)
-- Function only: no existing data is modified.
-- Rollback: supabase/rollbacks/20261223120100_set_order_delivery_window.down.sql
CREATE FUNCTION public.set_order_delivery_window(
  p_order uuid,
  p_actor uuid,
  p_day date,
  p_start time DEFAULT NULL,
  p_end time DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'Asia/Baku')::date;
  v_slot_id uuid;
  v_old jsonb;
  v_new jsonb;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required for delivery window change' USING ERRCODE = 'ST054';
  END IF;

  PERFORM public.assert_row_in_store('orders', p_order);
  PERFORM public.assert_row_in_store('users', p_actor);
  PERFORM public.require_permission(p_actor, ARRAY['orders.manage']);

  SELECT o.* INTO v_order
  FROM public.orders AS o
  WHERE o.id = p_order
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;

  IF v_order.is_pickup THEN
    IF v_order.status IN ('delivered'::public.order_status, 'refused_at_delivery'::public.order_status, 'cancelled'::public.order_status) THEN
      RAISE EXCEPTION 'Delivery window can no longer be changed for status %', v_order.status USING ERRCODE = 'OR023';
    END IF;
  ELSE
    IF v_order.status IN ('shipped'::public.order_status, 'delivered'::public.order_status, 'refused_at_delivery'::public.order_status, 'cancelled'::public.order_status) THEN
      RAISE EXCEPTION 'Delivery window can no longer be changed for status %', v_order.status USING ERRCODE = 'OR023';
    END IF;
  END IF;

  IF p_day IS NULL OR p_day < v_today THEN
    RAISE EXCEPTION 'Delivery day cannot be empty or in the past: %', p_day USING ERRCODE = 'OR024';
  END IF;

  IF (p_start IS NULL) <> (p_end IS NULL) OR (p_start IS NOT NULL AND p_end <= p_start) THEN
    RAISE EXCEPTION 'Delivery window hours must be a valid start < end pair' USING ERRCODE = 'OR024';
  END IF;

  -- to_char(NULL::time, 'HH24:MI') returns NULL natively.
  v_old := jsonb_build_object(
    'promised_from', v_order.promised_from,
    'promised_to', v_order.promised_to,
    'delivery_time_choice', v_order.delivery_time_choice,
    'delivery_slot_start', to_char(v_order.delivery_slot_start, 'HH24:MI'),
    'delivery_slot_end', to_char(v_order.delivery_slot_end, 'HH24:MI')
  );

  v_new := jsonb_build_object(
    'promised_from', p_day,
    'promised_to', p_day,
    'delivery_time_choice', 'date',
    'delivery_slot_start', to_char(p_start, 'HH24:MI'),
    'delivery_slot_end', to_char(p_end, 'HH24:MI')
  );

  IF v_new = v_old THEN
    RETURN jsonb_build_object('changed', false) || v_old;
  END IF;

  IF p_start IS NOT NULL THEN
    SELECT s.id INTO v_slot_id
    FROM public.delivery_slots AS s
    WHERE s.store_id = v_order.store_id
      AND s.is_pickup = v_order.is_pickup
      AND s.start_time = p_start
      AND s.end_time = p_end
    LIMIT 1;
  END IF;

  UPDATE public.orders AS o
  SET delivery_time_choice = 'date',
      promised_from = p_day,
      promised_to = p_day,
      delivery_slot_id = v_slot_id,
      delivery_slot_start = p_start,
      delivery_slot_end = p_end
  WHERE o.id = p_order;

  INSERT INTO public.order_window_changes (order_id, changed_by, old_value, new_value)
  VALUES (p_order, p_actor, v_old, v_new);

  RETURN jsonb_build_object('changed', true) || v_new;
END;
$function$;

COMMENT ON FUNCTION public.set_order_delivery_window(uuid, uuid, date, time, time) IS 'perm:orders.manage';
REVOKE ALL ON FUNCTION public.set_order_delivery_window(uuid, uuid, date, time, time) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_order_delivery_window(uuid, uuid, date, time, time) TO service_role, store_api;
