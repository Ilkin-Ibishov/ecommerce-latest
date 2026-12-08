-- audit_log.store_id defaults to default_store_id(), which is NULL for a service_role call without a store header
-- (the provisioning owner step), so set_user_role failed with a not-null violation on every store after the first.
-- Both functions that write the audit row now take the store from the row they change.
-- Applies cleanly to an empty database and to one with rows: only function bodies change.

CREATE OR REPLACE FUNCTION public.set_user_role(p_actor uuid, p_user uuid, p_role text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_old_role text;
  v_store uuid;
BEGIN
  SELECT role, store_id INTO v_old_role, v_store
  FROM public.users
  WHERE id = p_user
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found' USING ERRCODE = 'ST041';
  END IF;

  IF v_old_role = p_role THEN
    RETURN v_old_role;
  END IF;

  UPDATE public.users
  SET role = p_role
  WHERE id = p_user;

  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (
    v_store,
    p_actor,
    'change_user_role',
    'user',
    p_user,
    jsonb_build_object('old_role', v_old_role, 'new_role', p_role)
  );

  RETURN v_old_role;
END;
$function$;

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
BEGIN
  SELECT o.delivery_fee_azn, o.total_azn, o.status, o.store_id
  INTO v_old_fee, v_old_total, v_status, v_store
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

  UPDATE public.orders AS o
  SET delivery_fee_azn = p_fee
  WHERE o.id = p_order
  RETURNING o.total_azn INTO v_new_total;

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
