-- #493: money functions that list order statuses.
-- record_order_transfer: an open order takes a transfer, including the new preparing and delivery_failed statuses.
-- set_pickup_order_delivered: a pickup order is handed over from ready_for_dispatch (FR-08); one that was moved to
--   shipped before #493 still hands over from shipped.
-- Same signatures, security and grants.

CREATE OR REPLACE FUNCTION public.record_order_transfer(p_order uuid, p_actor uuid, p_amount numeric, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_paid numeric;
  v_row public.order_transfers;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  PERFORM public.assert_row_in_store('users', p_actor);

  SELECT o.status, o.total_azn, o.store_id INTO v_order FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;
  IF v_order.status NOT IN ('pending'::public.order_status, 'phone_verified'::public.order_status,
                            'preparing'::public.order_status, 'ready_for_dispatch'::public.order_status,
                            'shipped'::public.order_status, 'delivery_failed'::public.order_status) THEN
    RAISE EXCEPTION 'Order % is % and takes no transfer', p_order, v_order.status USING ERRCODE = 'OR005';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) THEN
    RAISE EXCEPTION 'A transfer is a positive amount in qəpik' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(sum(t.amount), 0) INTO v_paid
  FROM public.order_transfers AS t WHERE t.order_id = p_order AND t.voided_at IS NULL;
  IF v_paid + p_amount > v_order.total_azn THEN
    RAISE EXCEPTION 'Transfers % would pass the order total %', v_paid + p_amount, v_order.total_azn
      USING ERRCODE = 'OR006';
  END IF;

  INSERT INTO public.order_transfers (store_id, order_id, amount, note, recorded_by)
  VALUES (v_order.store_id, p_order, p_amount, NULLIF(btrim(p_note), ''), p_actor)
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.set_pickup_order_delivered(p_order uuid, p_method text, p_actor uuid)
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
  -- #493: a pickup order is handed over from ready_for_dispatch; one shipped before #493 still from shipped.
  IF NOT v_order.is_pickup
     OR v_order.status NOT IN ('ready_for_dispatch'::public.order_status, 'shipped'::public.order_status) THEN
    RAISE EXCEPTION 'Order % is not a pickup order ready to hand over', p_order USING ERRCODE = 'ST146';
  END IF;
  SELECT m.to_collect INTO v_due FROM public.order_marks m WHERE m.order_id = p_order;
  IF COALESCE(v_due, 0) > 0 THEN
    INSERT INTO public.pickup_payments (store_id, order_id, method, amount, actor_id)
    VALUES (v_order.store_id, p_order, p_method, v_due, p_actor);
  END IF;
  RETURN QUERY SELECT * FROM public.set_order_status(p_order, 'delivered'::public.order_status, p_actor, NULL);
END;
$function$
;
