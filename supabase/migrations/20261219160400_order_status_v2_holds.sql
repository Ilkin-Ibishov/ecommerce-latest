-- #493: an order in preparing still holds its stock (the holds end when it becomes ready_for_dispatch), so the places
-- that read active order holds by status count preparing with pending and phone_verified.
-- order_aged_holds (#440, 20261218120100): same columns, preparing added to the filter.
-- verify_stock_integrity (latest: 20261214130000_verify_stock_integrity_s4.sql): an active order hold is wrong only
--   once the order has left pending, phone_verified and preparing. Same signature, security and grants.
-- No rows change. The 30-day delivery date filter on order_aged_holds comes with scheduled orders (phase 3).
CREATE OR REPLACE VIEW public.order_aged_holds WITH (security_invoker = true) AS
SELECT
  o.store_id,
  o.id,
  o.status,
  o.source,
  o.customer_name,
  o.customer_phone,
  o.total_azn,
  o.created_at,
  MIN(r.created_at) AS oldest_hold_at,
  SUM(r.quantity)::numeric(12,3) AS held_units,
  COUNT(r.id)::integer AS held_lines
FROM public.orders AS o
JOIN public.order_items AS oi ON oi.order_id = o.id AND oi.store_id = o.store_id
JOIN public.reservations AS r ON r.order_item_id = oi.id AND r.store_id = o.store_id
WHERE r.hold_type = 'order_hold'
  AND r.status = 'active'
  AND o.status IN ('pending'::public.order_status, 'phone_verified'::public.order_status,
                   'preparing'::public.order_status)
GROUP BY o.store_id, o.id, o.status, o.source, o.customer_name, o.customer_phone, o.total_azn, o.created_at;

CREATE OR REPLACE FUNCTION public.verify_stock_integrity()
 RETURNS TABLE(variant_id uuid, sku text, check_name text, expected_value numeric, actual_value numeric, diff numeric, details text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
BEGIN
  IF public.current_store_id() IS NULL THEN
    RAISE EXCEPTION 'verify_stock_integrity needs the store it checks in request.jwt.claims or the store header'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  (
    WITH ledger_totals AS (
      SELECT sm.variant_id, COALESCE(SUM(sm.quantity_delta), 0) AS true_qty
      FROM public.stock_movements sm
      GROUP BY sm.variant_id
    )
    SELECT
      pv.id AS variant_id,
      pv.sku,
      'ledger_vs_on_hand'::text AS check_name,
      COALESCE(lt.true_qty, 0) AS expected_value,
      pv.on_hand AS actual_value,
      (pv.on_hand - COALESCE(lt.true_qty, 0)) AS diff,
      'Cached on_hand does not match sum of stock_movements'::text AS details
    FROM public.product_variants pv
    LEFT JOIN ledger_totals lt ON lt.variant_id = pv.id
    WHERE pv.on_hand IS DISTINCT FROM COALESCE(lt.true_qty, 0)
  )

  UNION ALL

  (
    -- S3: the running state on variant_costs must match the ledger.
    WITH ledger_totals AS (
      SELECT sm.variant_id, COALESCE(SUM(sm.quantity_delta), 0) AS true_qty
      FROM public.stock_movements sm
      GROUP BY sm.variant_id
    )
    SELECT
      pv.id AS variant_id,
      pv.sku,
      'projection_vs_ledger'::text AS check_name,
      COALESCE(lt.true_qty, 0) AS expected_value,
      vc.running_qty AS actual_value,
      (vc.running_qty - COALESCE(lt.true_qty, 0)) AS diff,
      'variant_costs.running_qty diverges from cumulative ledger sum'::text AS details
    FROM public.variant_costs vc
    JOIN public.product_variants pv ON pv.id = vc.variant_id
    LEFT JOIN ledger_totals lt ON lt.variant_id = vc.variant_id
    WHERE vc.running_qty IS DISTINCT FROM COALESCE(lt.true_qty, 0)
  )

  UNION ALL

  (
    SELECT
      pv.id AS variant_id,
      pv.sku,
      'unvalued_movement'::text AS check_name,
      1::numeric AS expected_value,
      0::numeric AS actual_value,
      -1::numeric AS diff,
      ('Movement ' || sm.id::text || ' has no row in stock_movement_costs')::text AS details
    FROM public.stock_movements sm
    JOIN public.product_variants pv ON pv.id = sm.variant_id
    LEFT JOIN public.stock_movement_costs smc ON smc.movement_id = sm.id
    WHERE smc.movement_id IS NULL
  )

  UNION ALL

  (
    SELECT
      pv.id AS variant_id,
      pv.sku,
      'cache_vs_projection'::text AS check_name,
      ROUND(COALESCE(vc.avg_cost, vc.cost_price), 2) AS expected_value,
      vc.cost_price AS actual_value,
      (vc.cost_price - ROUND(COALESCE(vc.avg_cost, vc.cost_price), 2)) AS diff,
      'variant_costs.cost_price cache differs from the running average'::text AS details
    FROM public.variant_costs vc
    JOIN public.product_variants pv ON pv.id = vc.variant_id
    WHERE vc.cost_price IS DISTINCT FROM ROUND(COALESCE(vc.avg_cost, vc.cost_price), 2)
  )

  UNION ALL

  (
    -- S4: an order hold ends when its order leaves phone_verified (or preparing, #493).
    SELECT
      r.variant_id AS variant_id,
      pv.sku,
      'order_hold_past_phone_verified'::text AS check_name,
      0::numeric AS expected_value,
      r.quantity AS actual_value,
      r.quantity AS diff,
      ('Reservation ' || r.id::text || ' is active on order ' || o.id::text || ' in status ' || o.status::text)::text
        AS details
    FROM public.reservations r
    JOIN public.order_items oi ON oi.id = r.order_item_id
    JOIN public.orders o ON o.id = oi.order_id
    JOIN public.product_variants pv ON pv.id = r.variant_id
    WHERE r.hold_type = 'order_hold' AND r.status = 'active'
      AND o.status NOT IN ('pending', 'phone_verified', 'preparing')
  )

  UNION ALL

  (
    -- S4: units back from the courier (received or not returned) never exceed the units that went out.
    SELECT
      oi.variant_id AS variant_id,
      oi.sku_snapshot AS sku,
      'courier_outstanding_negative'::text AS check_name,
      0::numeric AS expected_value,
      b.outstanding_quantity::numeric AS actual_value,
      b.outstanding_quantity::numeric AS diff,
      ('Order line ' || b.item_id::text || ' of order ' || b.order_id::text
        || ' has more units back than went out with the courier')::text AS details
    FROM public.order_courier_balances b
    JOIN public.order_items oi ON oi.id = b.item_id
    WHERE b.outstanding_quantity < 0
  );
END;
$function$
;
