-- ORD-016: Release coupon_usages and decrement coupons.used_count atomically when cancelling an order.
-- Decision: applies to 'cancelled' only (not 'refused_at_delivery', where the order was already dispatched).
-- Source definition: supabase/migrations/20261205120000_set_order_status_rpc.sql

CREATE OR REPLACE FUNCTION public.set_order_status (
  p_order  uuid,
  p_status public.order_status,
  p_actor  uuid
)
  RETURNS TABLE (
    old_status       text,
    new_status       text,
    delivery_fee_azn numeric,
    total_azn        numeric,
    restocked_count  integer
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
  AS $function$
DECLARE
  v_old_status      public.order_status;
  v_delivery_fee    numeric(10,2);
  v_total           numeric(10,2);
  v_coupon_id       uuid;
  v_store_id        uuid;
  v_deleted_usages  integer := 0;
  v_allowed         boolean := false;
  v_restocked_count integer := 0;
  v_note            text;
  v_rec             record;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required for order status change'
      USING ERRCODE = 'ST054';
  END IF;

  -- Lock the order row to serialize concurrent status changes, restocks, and coupon release.
  SELECT o.status, o.delivery_fee_azn, o.total_azn, o.coupon_id, o.store_id
  INTO v_old_status, v_delivery_fee, v_total, v_coupon_id, v_store_id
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

  -- Restock tracked variants once on cancellation or refusal at delivery.
  IF p_status IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status) THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.stock_movements AS sm
      WHERE sm.reference_type = 'order'
        AND sm.reference_id = p_order::text
        AND sm.reason = 'customer_return'::public.stock_movement_reason
    ) THEN
      v_note := CASE
        WHEN p_status = 'cancelled'::public.order_status THEN 'Order cancelled'
        ELSE 'Refused at delivery'
      END;

      FOR v_rec IN
        WITH resolved_lines AS (
          SELECT
            COALESCE(
              oi.variant_id,
              (
                SELECT pv0.id
                FROM public.product_variants AS pv0
                WHERE pv0.product_id = oi.product_id
                  AND pv0.is_default = true
                LIMIT 1
              )
            ) AS resolved_variant_id,
            oi.quantity
          FROM public.order_items AS oi
          WHERE oi.order_id = p_order
        ),
        aggregated AS (
          SELECT
            rl.resolved_variant_id AS variant_id,
            SUM(rl.quantity)::numeric(12,3) AS restock_qty
          FROM resolved_lines AS rl
          WHERE rl.resolved_variant_id IS NOT NULL
          GROUP BY rl.resolved_variant_id
        )
        SELECT agg.variant_id, agg.restock_qty, pv.track_stock
        FROM aggregated AS agg
        JOIN public.product_variants AS pv ON pv.id = agg.variant_id
        ORDER BY pv.id ASC
        FOR UPDATE OF pv
      LOOP
        -- Skip non-tracked variants so trg_apply_stock_movement does not raise ST030.
        IF v_rec.track_stock AND v_rec.restock_qty > 0 THEN
          INSERT INTO public.stock_movements (
            store_id,
            variant_id,
            quantity_delta,
            reason,
            reference_type,
            reference_id,
            actor_id,
            note
          ) VALUES (
            v_store_id,
            v_rec.variant_id,
            v_rec.restock_qty,
            'customer_return'::public.stock_movement_reason,
            'order',
            p_order::text,
            p_actor,
            v_note
          );

          PERFORM public.recompute_variant_cost(v_rec.variant_id, now());
          v_restocked_count := v_restocked_count + 1;
        END IF;
      END LOOP;
    END IF;
  END IF;

  old_status := v_old_status::text;
  new_status := p_status::text;
  delivery_fee_azn := v_delivery_fee;
  total_azn := v_total;
  restocked_count := v_restocked_count;
  RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_order_status(uuid, public.order_status, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_order_status(uuid, public.order_status, uuid) TO service_role;
