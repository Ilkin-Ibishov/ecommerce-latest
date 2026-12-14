-- S4 WP1 (docs/archive/design-notes/s4-stock-flows.md §1, rules §3 Q2/Q6, §4 partial refusal): the stock steps of an order
-- status change. Orders placed from S4 on (stock_taken_at_placement = false):
--   courier_assigned                      the order's holds are fulfilled and one online_sale per tracked line takes
--                                         its units out of on hand, at the cost the line kept (S3); refused with
--                                         ST070 (DETAIL: JSON list of {variant_id, sku, title, on_hand, needed})
--                                         when on hand is short, whatever allow_negative_stock says
--   cancelled from pending/phone_verified the holds are released; no movement
--   cancelled from courier_assigned,      every tracked unit is "with the courier" (order_courier_events 'out');
--   refused_at_delivery                   no movement until the shop receives them (20261214100600)
-- delivered with p_refused = [{item_id, quantity}] (any order): those units are with the courier (ST071 when the
-- list is not valid or the status is not delivered). Orders placed before S4 restock at cancel or refusal exactly as
-- before (AC 10). Lock order: the order row, then its holds, then its variants by id, then cost rows (movement
-- trigger). The helpers are written with the tables they serve (20261214100210, 100220, 100230) and are
-- internal: no client role may execute them.
-- set_order_status: body from 20261213210410 with the stock steps moved into the helpers, a store check on the order
-- (AR-18) and the new p_refused argument; the 3-argument function is dropped, grants re-stated.
-- No data changes, so it applies the same way to an empty database and to one with rows.

DROP FUNCTION public.set_order_status(uuid, public.order_status, uuid);

CREATE FUNCTION public.set_order_status(p_order uuid, p_status public.order_status, p_actor uuid, p_refused jsonb DEFAULT NULL)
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
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required for order status change'
      USING ERRCODE = 'ST054';
  END IF;
  -- Stock audit AR-18: the order must belong to the caller's store before it is read or locked.
  PERFORM public.assert_row_in_store('orders', p_order);

  -- Lock the order row to serialize concurrent status changes, stock steps and coupon release.
  SELECT o.status, o.delivery_fee_azn, o.total_azn, o.coupon_id, o.store_id, o.stock_taken_at_placement
  INTO v_old_status, v_delivery_fee, v_total, v_coupon_id, v_store_id, v_legacy
  FROM public.orders AS o
  WHERE o.id = p_order
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order
      USING ERRCODE = 'ST050';
  END IF;

  -- Enforce the order status state machine.
  v_allowed := CASE v_old_status
    WHEN 'pending'::public.order_status THEN
      p_status IN ('phone_verified'::public.order_status, 'cancelled'::public.order_status)
    WHEN 'phone_verified'::public.order_status THEN
      p_status IN ('courier_assigned'::public.order_status, 'cancelled'::public.order_status)
    WHEN 'courier_assigned'::public.order_status THEN
      p_status IN ('shipped'::public.order_status, 'cancelled'::public.order_status)
    WHEN 'shipped'::public.order_status THEN
      p_status IN ('delivered'::public.order_status, 'refused_at_delivery'::public.order_status)
    ELSE false
  END;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Invalid order status transition from % to %', v_old_status, p_status
      USING ERRCODE = 'ST052';
  END IF;

  IF p_status IN (
    'courier_assigned'::public.order_status,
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
  ELSIF p_status = 'courier_assigned'::public.order_status THEN
    PERFORM public.assign_order_stock(p_order, v_store_id, p_actor);
  ELSIF p_status = 'cancelled'::public.order_status
        AND v_old_status IN ('pending'::public.order_status, 'phone_verified'::public.order_status) THEN
    PERFORM public.release_order_holds(p_order, p_actor);
  ELSIF p_status IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status) THEN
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

REVOKE ALL ON FUNCTION public.set_order_status(uuid, public.order_status, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_order_status(uuid, public.order_status, uuid, jsonb) TO service_role, store_api;
