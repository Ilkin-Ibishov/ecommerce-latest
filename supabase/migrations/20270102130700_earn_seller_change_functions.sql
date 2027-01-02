-- #959 (docs/design-notes/earn-02.md): change a till or order seller, and assign a storefront seller.
-- Each function is SECURITY DEFINER, search_path empty, revoked from PUBLIC, anon and authenticated,
-- granted to service_role and store_api. sales.attribute, reason 1 to 200, switch, one change row, one audit row.
-- Applies to an empty database and to one with rows: new functions only.
-- Rollback: supabase/rollbacks/20270102130700_earn_seller_change_functions.down.sql

CREATE FUNCTION public.earn_require_change(p_actor uuid, p_reason text)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
DECLARE
  v_reason text := btrim(coalesce(p_reason, ''));
BEGIN
  PERFORM public.require_permission(p_actor, ARRAY['sales.attribute']);
  IF NOT public.staff_earnings_enabled(public.default_store_id()) THEN
    RAISE EXCEPTION 'Staff earnings are off' USING ERRCODE = 'ST187';
  END IF;
  IF char_length(v_reason) < 1 OR char_length(v_reason) > 200 THEN
    RAISE EXCEPTION 'A change needs a reason of 1 to 200 characters' USING ERRCODE = 'ST184';
  END IF;
  RETURN v_reason;
END;
$function$;

REVOKE ALL ON FUNCTION public.earn_require_change(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.earn_require_change(uuid, text) TO service_role, store_api;

CREATE FUNCTION public.change_counter_sale_seller(p_sale uuid, p_seller uuid, p_reason text, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_reason text;
  v_sale public.counter_sales%ROWTYPE;
BEGIN
  v_reason := public.earn_require_change(p_actor, p_reason);
  PERFORM public.assert_row_in_store('counter_sales', p_sale);
  SELECT * INTO v_sale FROM public.counter_sales AS s
  WHERE s.id = p_sale AND s.store_id = v_store FOR UPDATE;
  IF NOT FOUND OR v_sale.status NOT IN ('posted', 'needs_owner') THEN
    RAISE EXCEPTION 'This sale cannot change seller' USING ERRCODE = 'ST185';
  END IF;
  PERFORM public.earn_require_seller(v_store, p_seller);
  UPDATE public.counter_sales SET seller_id = p_seller WHERE id = p_sale;
  INSERT INTO public.sale_attribution_changes (
    store_id, entity_type, entity_id, field, old_user_id, new_user_id, changed_by, reason
  ) VALUES (v_store, 'counter_sale', p_sale, 'seller', v_sale.seller_id, p_seller, p_actor, v_reason);
  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (v_store, p_actor, 'change_counter_sale_seller', 'counter_sale', p_sale,
    jsonb_build_object('old_user_id', v_sale.seller_id, 'new_user_id', p_seller, 'reason', v_reason));
  RETURN jsonb_build_object('id', p_sale, 'seller_id', p_seller);
END;
$function$;

CREATE FUNCTION public.change_order_seller(p_order uuid, p_seller uuid, p_reason text, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_reason text;
  v_order public.orders%ROWTYPE;
BEGIN
  v_reason := public.earn_require_change(p_actor, p_reason);
  PERFORM public.assert_row_in_store('orders', p_order);
  SELECT * INTO v_order FROM public.orders AS o
  WHERE o.id = p_order AND o.store_id = v_store FOR UPDATE;
  IF NOT FOUND OR v_order.seller_id IS NULL THEN
    RAISE EXCEPTION 'This order cannot change seller' USING ERRCODE = 'ST186';
  END IF;
  PERFORM public.earn_require_seller(v_store, p_seller);
  UPDATE public.orders SET seller_id = p_seller WHERE id = p_order;
  INSERT INTO public.sale_attribution_changes (
    store_id, entity_type, entity_id, field, old_user_id, new_user_id, changed_by, reason
  ) VALUES (v_store, 'order', p_order, 'seller', v_order.seller_id, p_seller, p_actor, v_reason);
  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (v_store, p_actor, 'change_order_seller', 'order', p_order,
    jsonb_build_object('old_user_id', v_order.seller_id, 'new_user_id', p_seller, 'reason', v_reason));
  RETURN jsonb_build_object('id', p_order, 'seller_id', p_seller);
END;
$function$;

CREATE FUNCTION public.assign_order_seller(p_order uuid, p_seller uuid, p_reason text, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_reason text;
  v_order public.orders%ROWTYPE;
BEGIN
  v_reason := public.earn_require_change(p_actor, p_reason);
  PERFORM public.assert_row_in_store('orders', p_order);
  SELECT * INTO v_order FROM public.orders AS o
  WHERE o.id = p_order AND o.store_id = v_store FOR UPDATE;
  IF NOT FOUND OR v_order.seller_id IS NOT NULL THEN
    RAISE EXCEPTION 'This order cannot be assigned a seller' USING ERRCODE = 'ST186';
  END IF;
  PERFORM public.earn_require_seller(v_store, p_seller);
  UPDATE public.orders SET seller_id = p_seller WHERE id = p_order;
  INSERT INTO public.sale_attribution_changes (
    store_id, entity_type, entity_id, field, old_user_id, new_user_id, changed_by, reason
  ) VALUES (v_store, 'order', p_order, 'seller', NULL, p_seller, p_actor, v_reason);
  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (v_store, p_actor, 'assign_order_seller', 'order', p_order,
    jsonb_build_object('old_user_id', NULL, 'new_user_id', p_seller, 'reason', v_reason));
  RETURN jsonb_build_object('id', p_order, 'seller_id', p_seller);
END;
$function$;

REVOKE ALL ON FUNCTION public.change_counter_sale_seller(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.change_order_seller(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.assign_order_seller(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_counter_sale_seller(uuid, uuid, text, uuid) TO service_role, store_api;
GRANT EXECUTE ON FUNCTION public.change_order_seller(uuid, uuid, text, uuid) TO service_role, store_api;
GRANT EXECUTE ON FUNCTION public.assign_order_seller(uuid, uuid, text, uuid) TO service_role, store_api;
COMMENT ON FUNCTION public.change_counter_sale_seller(uuid, uuid, text, uuid) IS 'perm:sales.attribute';
COMMENT ON FUNCTION public.change_order_seller(uuid, uuid, text, uuid) IS 'perm:sales.attribute';
COMMENT ON FUNCTION public.assign_order_seller(uuid, uuid, text, uuid) IS 'perm:sales.attribute';
