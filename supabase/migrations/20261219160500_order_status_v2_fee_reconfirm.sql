-- #493 review: an order in preparing has no courier yet, so a raised total there waits for the customer's yes as it
-- does in phone_verified (docs/rules/04-orders.md). Before this, a fee raised in preparing cleared the pending
-- reconfirmation and the order went to ready_for_dispatch at the higher total.
CREATE OR REPLACE FUNCTION public.set_order_delivery_fee(p_actor uuid, p_order uuid, p_fee numeric)
 RETURNS TABLE(old_fee numeric, new_fee numeric, total_azn numeric, status text)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_old_fee numeric;
  v_old_total numeric;
  v_status public.order_status;
  v_new_total numeric;
  v_store uuid;
  v_method uuid;
  v_agreed numeric;
BEGIN
  PERFORM public.assert_row_in_store('orders', p_order);
  SELECT o.delivery_fee_azn, o.total_azn, o.status, o.store_id, o.delivery_method_id,
         COALESCE(o.confirmed_total, o.total_azn)
  INTO v_old_fee, v_old_total, v_status, v_store, v_method, v_agreed
  FROM public.orders AS o
  WHERE o.id = p_order
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'ST050';
  END IF;

  IF v_status IN ('delivered', 'cancelled', 'refused_at_delivery') THEN
    RAISE EXCEPTION 'Order status closed for fee modification' USING ERRCODE = 'ST051';
  END IF;

  IF v_old_fee IS NOT NULL AND v_old_fee = p_fee THEN
    old_fee := v_old_fee;
    new_fee := p_fee;
    total_azn := v_old_total;
    status := v_status::text;
    RETURN NEXT;
    RETURN;
  END IF;

  IF v_method IS NOT NULL THEN
    RAISE EXCEPTION 'The fee of this order comes from its delivery method' USING ERRCODE = 'DL010';
  END IF;

  UPDATE public.orders AS o
  SET delivery_fee_azn = p_fee
  WHERE o.id = p_order
  RETURNING o.total_azn INTO v_new_total;

  -- A first fee (none before) is the usual step on the way to a courier: it asks nothing. A changed fee does.
  IF v_old_fee IS NOT NULL THEN
    IF v_status IN ('phone_verified'::public.order_status, 'preparing'::public.order_status) AND v_new_total > v_agreed THEN
      UPDATE public.orders AS o SET confirmed_total = v_agreed WHERE o.id = p_order;
    ELSE
      UPDATE public.orders AS o SET confirmed_total = NULL WHERE o.id = p_order AND o.confirmed_total IS NOT NULL;
    END IF;
  END IF;

  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (
    v_store,
    p_actor,
    'set_delivery_fee',
    'order',
    p_order,
    jsonb_build_object(
      'old_fee', v_old_fee,
      'new_fee', p_fee,
      'old_total', v_old_total,
      'new_total', v_new_total
    )
  );

  old_fee := v_old_fee;
  new_fee := p_fee;
  total_azn := v_new_total;
  status := v_status::text;
  RETURN NEXT;
  RETURN;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.order_delivery_mark(p_order uuid, p_agreed numeric)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_status public.order_status;
  v_total numeric;
BEGIN
  SELECT o.status, o.total_azn INTO v_status, v_total FROM public.orders AS o WHERE o.id = p_order;
  IF v_status IN ('phone_verified'::public.order_status, 'preparing'::public.order_status) AND v_total > p_agreed THEN
    UPDATE public.orders AS o SET confirmed_total = p_agreed WHERE o.id = p_order;
    RETURN true;
  END IF;
  UPDATE public.orders AS o SET confirmed_total = NULL WHERE o.id = p_order AND o.confirmed_total IS NOT NULL;
  RETURN false;
END;
$function$
;
