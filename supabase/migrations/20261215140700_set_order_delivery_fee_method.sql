-- S10 (docs/archive/design-notes/s10-delivery.md §3, rules §4): the fee typed by the owner on a status change. Latest
-- definition read from schema.snapshot.txt (20261208160000); same signature, invoker rights and grants. Changes:
--  * an order with a delivery method takes its fee from the method only: a typed fee is refused (DL010);
--  * on an older order (no method), a changed fee (one was already set) that raises a phone_verified order's total above the total the customer
--    agreed to keeps that total in confirmed_total, as an edit does (S9 audit finding 6): a fee and a courier step in
--    one call (set_order_status_with_fee) is then refused by the "confirm again" guard (OR008) and rolls back. A fee
--    that brings the total back to the agreed total or below clears the mark.
-- Function only: no data changes.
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
    IF v_status = 'phone_verified'::public.order_status AND v_new_total > v_agreed THEN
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
$function$;
