-- #614: confirms a pending order (pending -> phone_verified) and records its agreed delivery/pickup window
-- in a single transaction, so a refused window or a refused status transition leaves nothing written.
-- Function only: no existing data changes.
-- Rollback: supabase/rollbacks/20261223120300_confirm_order_with_window.down.sql
CREATE FUNCTION public.confirm_order_with_window(
  p_order uuid,
  p_actor uuid,
  p_day date,
  p_start time DEFAULT NULL,
  p_end time DEFAULT NULL,
  p_fee numeric DEFAULT NULL
)
RETURNS TABLE(
  old_status text,
  new_status text,
  delivery_fee_azn numeric,
  total_azn numeric,
  restocked_count integer,
  old_fee numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_current public.order_status;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  PERFORM public.assert_row_in_store('users', p_actor);
  PERFORM public.require_permission(p_actor, ARRAY['orders.manage']);

  SELECT o.status INTO v_current FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;
  IF v_current <> 'pending'::public.order_status THEN
    RAISE EXCEPTION 'Delivery window can only be sent when confirming a pending order' USING ERRCODE = 'OR023';
  END IF;

  PERFORM public.set_order_delivery_window(p_order, p_actor, p_day, p_start, p_end);

  IF p_fee IS NOT NULL THEN
    RETURN QUERY
    SELECT r.old_status, r.new_status, r.delivery_fee_azn, r.total_azn, r.restocked_count, r.old_fee
    FROM public.set_order_status_with_fee(p_order, 'phone_verified'::public.order_status, p_actor, p_fee, '[]'::jsonb) AS r;
  ELSE
    RETURN QUERY
    SELECT r.old_status, r.new_status, r.delivery_fee_azn, r.total_azn, r.restocked_count, NULL::numeric
    FROM public.set_order_status(p_order, 'phone_verified'::public.order_status, p_actor, '[]'::jsonb) AS r;
  END IF;
END;
$function$;

COMMENT ON FUNCTION public.confirm_order_with_window(uuid, uuid, date, time, time, numeric) IS 'perm:orders.manage';
REVOKE ALL ON FUNCTION public.confirm_order_with_window(uuid, uuid, date, time, time, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_order_with_window(uuid, uuid, date, time, time, numeric) TO service_role, store_api;
