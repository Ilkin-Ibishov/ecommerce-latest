-- S7 follow-up (#346; rules 06-money): a pickup order with money still to collect is handed over only with the
-- payment recorded.
--   set_pickup_order_delivered(order, method, actor): owner or seller. The order must be a pickup order being
--     collected ('shipped'); ST146 otherwise or for a method that is not cash or card. With money to collect
--     (order_marks.to_collect > 0) it writes pickup_payments, then moves the order to delivered through
--     set_order_status (S4 stock steps), in one transaction, and returns set_order_status's row.
--   guard_pickup_payment (trigger): a pickup order with money to collect reaches delivered only with its payment
--     (ST147), so the plain status step cannot skip it. Orders already delivered are not touched.
-- Lock order: the order row first, as set_order_status. Functions and a trigger only: no data changes.
CREATE FUNCTION public.set_pickup_order_delivered(p_order uuid, p_method text, p_actor uuid)
RETURNS TABLE(old_status text, new_status text, delivery_fee_azn numeric, total_azn numeric, restocked_count integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_due numeric;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  PERFORM public.cash_box_role(p_actor, ARRAY['admin', 'staff']);
  IF p_method IS NULL OR p_method NOT IN ('cash', 'card') THEN
    RAISE EXCEPTION 'The customer pays cash or card' USING ERRCODE = 'ST146';
  END IF;
  SELECT o.id, o.store_id, o.status, o.is_pickup INTO v_order FROM public.orders o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;
  IF NOT v_order.is_pickup OR v_order.status <> 'shipped'::public.order_status THEN
    RAISE EXCEPTION 'Order % is not a pickup order being collected', p_order USING ERRCODE = 'ST146';
  END IF;
  SELECT m.to_collect INTO v_due FROM public.order_marks m WHERE m.order_id = p_order;
  IF COALESCE(v_due, 0) > 0 THEN
    INSERT INTO public.pickup_payments (store_id, order_id, method, amount, actor_id)
    VALUES (v_order.store_id, p_order, p_method, v_due, p_actor);
  END IF;
  RETURN QUERY SELECT * FROM public.set_order_status(p_order, 'delivered'::public.order_status, p_actor, NULL);
END;
$function$;
REVOKE ALL ON FUNCTION public.set_pickup_order_delivered(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_pickup_order_delivered(uuid, text, uuid) TO service_role, store_api;

CREATE FUNCTION public.guard_pickup_payment()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.is_pickup AND NEW.status = 'delivered'::public.order_status AND OLD.status IS DISTINCT FROM NEW.status
     AND EXISTS (SELECT 1 FROM public.order_marks m WHERE m.order_id = NEW.id AND m.to_collect > 0)
     AND NOT EXISTS (SELECT 1 FROM public.pickup_payments p WHERE p.store_id = NEW.store_id AND p.order_id = NEW.id) THEN
    RAISE EXCEPTION 'Record how the customer paid before handing the order over' USING ERRCODE = 'ST147';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.guard_pickup_payment() FROM PUBLIC, anon, authenticated, store_api;

CREATE TRIGGER trg_orders_pickup_payment_guard
  BEFORE UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_pickup_payment();
