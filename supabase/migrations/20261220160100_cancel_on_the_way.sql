-- #497 (FR-07, BR-16): starts from the latest set_order_status (20261219160100_order_status_v2_set_order_status.sql).
-- Changes: shipped may go to cancelled, only by the owner (DL044) and with a reason (DL039); the goods are marked as out
-- and go back to stock when the shop receives them, as after a refusal. An order placed before S4 (stock taken at
-- placement) is not cancelled on the way, because its restock would come before the goods (DL045): it is refused at the
-- door instead. Every cancel writes an order_cancellations row: the reason (from the transaction settings
-- app.cancel_order and app.cancel_reason, which cancel_order sets for that one order; after a failed attempt, the owner's
-- reason or whose fault it was) and cancelled_by_role (from the actor: owner, staff, customer, or system without one).
-- cancel_order(order, actor, reason) is the owner's cancel with its reason from any status a cancel is allowed from
-- except delivery_failed, which cancel_failed_delivery handles (DL032).
-- Same signature, SECURITY DEFINER and grants.
CREATE OR REPLACE FUNCTION public.set_order_status(p_order uuid, p_status public.order_status, p_actor uuid, p_refused jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE(old_status text, new_status text, delivery_fee_azn numeric, total_azn numeric, restocked_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_old_status      public.order_status;
  v_delivery_fee    numeric(10,2);
  v_total           numeric(10,2);
  v_coupon_id       uuid;
  v_store_id        uuid;
  v_legacy          boolean;
  v_deleted_usages  integer := 0;
  v_allowed         boolean := false;
  v_restocked_count integer := 0;
  v_is_pickup       boolean;
  v_preparing_on    boolean;
  v_actor_role      text;
  v_reason          text;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required for order status change'
      USING ERRCODE = 'ST054';
  END IF;
  -- Stock audit AR-18: the order must belong to the caller's store before it is read or locked.
  PERFORM public.assert_row_in_store('orders', p_order);

  -- Lock the order row to serialize concurrent status changes, stock steps and coupon release.
  SELECT o.status, o.delivery_fee_azn, o.total_azn, o.coupon_id, o.store_id, o.stock_taken_at_placement, o.is_pickup
  INTO v_old_status, v_delivery_fee, v_total, v_coupon_id, v_store_id, v_legacy, v_is_pickup
  FROM public.orders AS o
  WHERE o.id = p_order
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order
      USING ERRCODE = 'ST050';
  END IF;

  -- #497: who cancels decides cancelled_by_role; an order on its way is cancelled only by the owner, with a reason.
  -- The reason applies only to the order cancel_order set it for.
  IF current_setting('app.cancel_order', true) IS NOT DISTINCT FROM p_order::text THEN
    v_reason := NULLIF(btrim(current_setting('app.cancel_reason', true)), '');
  END IF;
  SELECT u.role INTO v_actor_role FROM public.users AS u WHERE u.id = p_actor AND u.store_id = v_store_id;

  -- #493: the preparing step is the store's choice (store setting delivery_preparing_step, off by default).
  SELECT COALESCE(bool_or(ss.value = 'true'), false) INTO v_preparing_on
  FROM public.store_settings AS ss
  WHERE ss.store_id = v_store_id AND ss.key = 'delivery_preparing_step';

  -- Enforce the order status state machine (#493, docs/rules/04-orders.md §4). A pickup order goes from
  -- ready_for_dispatch straight to delivered and is never shipped; a delivery order is never delivered from
  -- ready_for_dispatch. A pickup order shipped before #493 still finishes from shipped.
  v_allowed := CASE v_old_status
    WHEN 'pending'::public.order_status THEN
      p_status IN ('phone_verified'::public.order_status, 'cancelled'::public.order_status)
    WHEN 'phone_verified'::public.order_status THEN
      p_status IN ('ready_for_dispatch'::public.order_status, 'cancelled'::public.order_status)
      OR (p_status = 'preparing'::public.order_status AND v_preparing_on)
    WHEN 'preparing'::public.order_status THEN
      p_status IN ('ready_for_dispatch'::public.order_status, 'cancelled'::public.order_status)
    WHEN 'ready_for_dispatch'::public.order_status THEN
      p_status = 'cancelled'::public.order_status
      OR (p_status = 'shipped'::public.order_status AND NOT v_is_pickup)
      OR (p_status = 'delivered'::public.order_status AND v_is_pickup)
    WHEN 'shipped'::public.order_status THEN
      p_status IN ('delivered'::public.order_status, 'refused_at_delivery'::public.order_status,
                   'cancelled'::public.order_status)
      OR (p_status = 'delivery_failed'::public.order_status AND NOT v_is_pickup)
    WHEN 'delivery_failed'::public.order_status THEN
      p_status IN ('ready_for_dispatch'::public.order_status, 'cancelled'::public.order_status)
    ELSE false
  END;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Invalid order status transition from % to %', v_old_status, p_status
      USING ERRCODE = 'ST052';
  END IF;

  IF p_status = 'cancelled'::public.order_status THEN
    IF v_old_status = 'shipped'::public.order_status AND v_actor_role IS DISTINCT FROM 'admin' THEN
      RAISE EXCEPTION 'Only the owner cancels an order on its way' USING ERRCODE = 'DL044';
    END IF;
    IF v_old_status = 'shipped'::public.order_status AND v_legacy THEN
      RAISE EXCEPTION 'An order placed before stock steps is refused at the door, not cancelled on its way'
        USING ERRCODE = 'DL045';
    END IF;
    -- #496: a cancel after a failed attempt keeps the owner's reason, or says whose fault it was.
    IF v_reason IS NULL AND v_old_status = 'delivery_failed'::public.order_status THEN
      SELECT COALESCE(NULLIF(btrim(c.reason), ''), 'Failed delivery: ' || c.fault) INTO v_reason
      FROM public.order_failed_cancels AS c WHERE c.order_id = p_order;
    END IF;
    IF (v_reason IS NULL AND v_old_status = 'shipped'::public.order_status) OR char_length(COALESCE(v_reason, '')) > 500 THEN
      RAISE EXCEPTION 'A cancel needs its reason, at most 500 characters' USING ERRCODE = 'DL039';
    END IF;
  END IF;

  IF p_status IN (
    'ready_for_dispatch'::public.order_status,
    'shipped'::public.order_status,
    'delivered'::public.order_status
  ) AND v_delivery_fee IS NULL THEN
    RAISE EXCEPTION 'Delivery fee must be set before moving order to %', p_status
      USING ERRCODE = 'ST053';
  END IF;

  IF p_refused IS NOT NULL AND p_status <> 'delivered'::public.order_status THEN
    RAISE EXCEPTION 'Refused lines are recorded only when the order is delivered'
      USING ERRCODE = 'ST071';
  END IF;

  UPDATE public.orders AS o
  SET status = p_status
  WHERE o.id = p_order
  RETURNING o.delivery_fee_azn, o.total_azn
  INTO v_delivery_fee, v_total;

  INSERT INTO public.order_status_history (
    store_id,
    order_id,
    old_status,
    new_status,
    changed_by
  ) VALUES (
    v_store_id,
    p_order,
    v_old_status::text,
    p_status::text,
    p_actor
  );

  IF p_status = 'cancelled'::public.order_status THEN
    INSERT INTO public.order_cancellations (store_id, order_id, reason, cancelled_by_role, actor_id)
    VALUES (v_store_id, p_order, v_reason,
            CASE WHEN v_actor_role IS NULL THEN 'system' WHEN v_actor_role = 'admin' THEN 'owner'
                 WHEN v_actor_role = 'customer' THEN 'customer' ELSE 'staff' END,
            CASE WHEN v_actor_role IS NOT NULL THEN p_actor END);
  END IF;

  -- Release coupon usage on cancellation only (idempotent via deleted row count).
  IF p_status = 'cancelled'::public.order_status AND v_coupon_id IS NOT NULL THEN
    DELETE FROM public.coupon_usages AS cu
    WHERE cu.order_id = p_order
      AND cu.coupon_id = v_coupon_id
      AND cu.store_id = v_store_id;
    GET DIAGNOSTICS v_deleted_usages = ROW_COUNT;

    IF v_deleted_usages > 0 THEN
      UPDATE public.coupons AS c
      SET used_count = GREATEST(0, c.used_count - v_deleted_usages)
      WHERE c.id = v_coupon_id
        AND c.store_id = v_store_id;
    END IF;
  END IF;

  -- Stock steps (design note §1), after the coupon release as the restock was before.
  IF v_legacy THEN
    IF p_status IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status) THEN
      v_restocked_count := public.restock_legacy_order(p_order, v_store_id, p_actor,
        CASE WHEN p_status = 'cancelled'::public.order_status THEN 'Order cancelled' ELSE 'Refused at delivery' END);
    END IF;
  ELSIF p_status = 'ready_for_dispatch'::public.order_status
        AND v_old_status <> 'delivery_failed'::public.order_status THEN
    -- A redelivery after a failed attempt takes no stock again: the goods left the shelf the first time.
    PERFORM public.assign_order_stock(p_order, v_store_id, p_actor);
  ELSIF p_status = 'cancelled'::public.order_status
        AND v_old_status IN ('pending'::public.order_status, 'phone_verified'::public.order_status,
                             'preparing'::public.order_status) THEN
    PERFORM public.release_order_holds(p_order, p_actor);
  ELSIF p_status IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status) THEN
    -- #497: a cancel on the way is like a refusal: the goods are out and come back to stock when the shop receives them.
    PERFORM public.record_courier_out(p_order, v_store_id, p_actor, NULL);
  END IF;
  IF p_status = 'delivered'::public.order_status AND p_refused IS NOT NULL THEN
    PERFORM public.record_courier_out(p_order, v_store_id, p_actor, p_refused);
  END IF;

  old_status := v_old_status::text;
  new_status := p_status::text;
  delivery_fee_azn := v_delivery_fee;
  total_azn := v_total;
  restocked_count := v_restocked_count;
  RETURN NEXT;
END;
$function$;

CREATE FUNCTION public.cancel_order(p_order uuid, p_actor uuid, p_reason text)
RETURNS TABLE(old_status text, new_status text, delivery_fee_azn numeric, total_azn numeric, restocked_count integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_reason text := NULLIF(btrim(p_reason), '');
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  IF NOT EXISTS (SELECT 1 FROM public.users AS u JOIN public.orders AS o ON o.store_id = u.store_id
                 WHERE u.id = p_actor AND o.id = p_order AND u.role = 'admin') THEN
    RAISE EXCEPTION 'Only the owner cancels an order' USING ERRCODE = 'DL044';
  END IF;
  IF EXISTS (SELECT 1 FROM public.orders AS o WHERE o.id = p_order AND o.status = 'delivery_failed'::public.order_status) THEN
    RAISE EXCEPTION 'An order after a failed attempt is cancelled with who caused it' USING ERRCODE = 'DL032';
  END IF;
  IF v_reason IS NULL OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'A cancel needs its reason, at most 500 characters' USING ERRCODE = 'DL039';
  END IF;
  PERFORM set_config('app.cancel_order', p_order::text, true);
  PERFORM set_config('app.cancel_reason', v_reason, true);
  RETURN QUERY SELECT * FROM public.set_order_status(p_order, 'cancelled'::public.order_status, p_actor, NULL);
  PERFORM set_config('app.cancel_order', '', true);
  PERFORM set_config('app.cancel_reason', '', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.cancel_order(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_order(uuid, uuid, text) TO service_role, store_api;
