-- S4 WP4 (AC 24): restock_legacy_order follows the S4 lock order. It locked each variant inside its loop, one by
-- one, with that variant's movement (and so its cost row) written before the next lock. Ascending ids keep that
-- free of a cycle today, but the design note's rule is one lock of every variant by id before the first movement,
-- so a later change to the loop cannot break it. Steps: 1. the order (locked by set_order_status, its caller);
-- 2. the order's variants by id, before any movement; movements by variant id; 3. cost rows by the cost engine.
-- Body otherwise as in 20261214100000_orders_stock_taken_at_placement.sql; still internal (no client grant).

CREATE OR REPLACE FUNCTION public.restock_legacy_order(p_order_id uuid, p_store_id uuid, p_actor_id uuid, p_note text)
RETURNS integer
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_restocked_count integer := 0;
  v_rec record;
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.stock_movements AS sm
    WHERE sm.reference_type = 'order' AND sm.reference_id = p_order_id::text
      AND sm.reason = 'customer_return'::public.stock_movement_reason
  ) THEN
    RETURN 0;
  END IF;
  PERFORM 1 FROM public.product_variants AS pv
  WHERE pv.id IN (SELECT l.variant_id FROM public.order_item_variants(p_order_id) AS l WHERE l.variant_id IS NOT NULL)
  ORDER BY pv.id
  FOR UPDATE;
  FOR v_rec IN
    SELECT l.variant_id, SUM(l.quantity)::numeric(12,3) AS restock_qty, bool_and(l.track_stock) AS track_stock
    FROM public.order_item_variants(p_order_id) AS l
    WHERE l.variant_id IS NOT NULL
    GROUP BY l.variant_id
    ORDER BY l.variant_id
  LOOP
    -- Skip non-tracked variants so trg_apply_stock_movement does not raise ST030.
    IF v_rec.track_stock AND v_rec.restock_qty > 0 THEN
      INSERT INTO public.stock_movements (
        store_id, variant_id, quantity_delta, reason, reference_type, reference_id, actor_id, note
      ) VALUES (
        p_store_id, v_rec.variant_id, v_rec.restock_qty, 'customer_return'::public.stock_movement_reason,
        'order', p_order_id::text, p_actor_id, p_note
      );
      v_restocked_count := v_restocked_count + 1;
    END IF;
  END LOOP;
  RETURN v_restocked_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.restock_legacy_order(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated, store_api, service_role;
