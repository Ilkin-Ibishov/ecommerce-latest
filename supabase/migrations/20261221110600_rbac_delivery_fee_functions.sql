-- #539 F3 (rbac-v1.md Appendix B note, §4.2, S52): changing an order's delivery fee needs orders.delivery_fee,
-- in set_order_delivery_fee and in set_order_status_with_fee (which calls it). Until now only the API held this
-- rule (owner only). The owner has every key, so the owner's outcome is unchanged.
-- Each body is copied from its latest definition (named per function); only the role checks change. Signatures,
-- SECURITY DEFINER/INVOKER, search_path and grants are unchanged (CREATE OR REPLACE keeps grants). A pure refusal is
-- now RB001 (403 missing_permission, from require_permission); outcome branches keep their codes. Every function that
-- checks a permission carries COMMENT 'perm:<expr>' (registry RPC_PERMISSIONS, §9.1). No rows change, so this applies
-- to an empty database and to one with data.
-- Rollback: supabase/rollbacks/20261221110600_rbac_delivery_fee_functions.down.sql

-- set_order_delivery_fee: source 20261219160500_order_status_v2_fee_reconfirm.sql.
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
  PERFORM public.require_permission(p_actor, ARRAY['orders.delivery_fee']);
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
$function$;
COMMENT ON FUNCTION public.set_order_delivery_fee(uuid, uuid, numeric) IS 'perm:orders.delivery_fee';

-- set_order_status_with_fee: source 20261214140200_set_order_status_with_fee.sql.
CREATE OR REPLACE FUNCTION public.set_order_status_with_fee(p_order uuid, p_status order_status, p_actor uuid, p_fee numeric, p_refused jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE(old_fee numeric, new_fee numeric, old_status text, new_status text, delivery_fee_azn numeric, total_azn numeric, restocked_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_fee record;
  v_status record;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required for order status change' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  PERFORM public.require_permission(p_actor, ARRAY['orders.delivery_fee']);

  SELECT f.old_fee, f.new_fee INTO v_fee
  FROM public.set_order_delivery_fee(p_actor, p_order, p_fee) AS f;
  SELECT s.old_status, s.new_status, s.delivery_fee_azn, s.total_azn, s.restocked_count INTO v_status
  FROM public.set_order_status(p_order, p_status, p_actor, p_refused) AS s;

  old_fee := v_fee.old_fee;
  new_fee := v_fee.new_fee;
  old_status := v_status.old_status;
  new_status := v_status.new_status;
  delivery_fee_azn := v_status.delivery_fee_azn;
  total_azn := v_status.total_azn;
  restocked_count := v_status.restocked_count;
  RETURN NEXT;
END;
$function$;
COMMENT ON FUNCTION public.set_order_status_with_fee(uuid, order_status, uuid, numeric, jsonb) IS 'perm:orders.delivery_fee';
