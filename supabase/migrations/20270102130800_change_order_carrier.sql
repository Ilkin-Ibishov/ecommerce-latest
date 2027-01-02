-- #959 (docs/design-notes/earn-02.md): change the credited carrier on a delivered order.
-- One UPDATE sets carrier_user_id and sets courier_id to the new user when that user is a courier, otherwise null.
-- Refusals match assign_order_carrier: DL020, DL021, DL026, DL027. Only a delivered order: ST189.
-- Applies to an empty database and to one with rows: a new function only.
-- Rollback: supabase/rollbacks/20270102130800_change_order_carrier.down.sql

CREATE FUNCTION public.change_order_carrier(p_order uuid, p_carrier uuid, p_reason text, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_reason text;
  v_order public.orders%ROWTYPE;
  v_role text;
BEGIN
  v_reason := public.earn_require_change(p_actor, p_reason);
  PERFORM public.assert_row_in_store('orders', p_order);
  PERFORM public.assert_row_in_store('users', p_carrier);
  SELECT * INTO v_order FROM public.orders AS o
  WHERE o.id = p_order AND o.store_id = v_store FOR UPDATE;
  IF NOT FOUND OR v_order.status <> 'delivered'::public.order_status THEN
    RAISE EXCEPTION 'Only a delivered order can change carrier' USING ERRCODE = 'ST189';
  END IF;
  SELECT u.role INTO v_role FROM public.users AS u WHERE u.id = p_carrier AND u.store_id = v_store;
  IF v_role IS NULL OR v_role NOT IN ('courier', 'staff', 'admin') THEN
    RAISE EXCEPTION 'Not someone of this store who can deliver: %', p_carrier USING ERRCODE = 'DL020';
  END IF;
  IF v_order.is_pickup THEN
    RAISE EXCEPTION 'A pickup order takes no courier' USING ERRCODE = 'DL021';
  END IF;
  IF v_order.delivery_kind IN ('external', 'post') THEN
    RAISE EXCEPTION 'A service or the post carries this order, not a person' USING ERRCODE = 'DL026';
  END IF;
  IF v_role IN ('staff', 'admin') AND NOT public.self_delivery_enabled(v_store) THEN
    RAISE EXCEPTION 'This store has the owner and sellers delivering turned off' USING ERRCODE = 'DL027';
  END IF;
  UPDATE public.orders
  SET carrier_user_id = p_carrier,
      courier_id = CASE WHEN v_role = 'courier' THEN p_carrier ELSE NULL END
  WHERE id = p_order;
  INSERT INTO public.sale_attribution_changes (
    store_id, entity_type, entity_id, field, old_user_id, new_user_id, changed_by, reason
  ) VALUES (v_store, 'order', p_order, 'carrier', v_order.carrier_user_id, p_carrier, p_actor, v_reason);
  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (v_store, p_actor, 'change_order_carrier', 'order', p_order,
    jsonb_build_object('old_user_id', v_order.carrier_user_id, 'new_user_id', p_carrier, 'reason', v_reason));
  RETURN jsonb_build_object('id', p_order, 'carrier_user_id', p_carrier);
END;
$function$;

REVOKE ALL ON FUNCTION public.change_order_carrier(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_order_carrier(uuid, uuid, text, uuid) TO service_role, store_api;
COMMENT ON FUNCTION public.change_order_carrier(uuid, uuid, text, uuid) IS 'perm:sales.attribute';
