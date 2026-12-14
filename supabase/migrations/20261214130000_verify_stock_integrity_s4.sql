-- S4 WP4 (docs/archive/design-notes/s4-stock-flows.md §5, AC 25): verify_stock_integrity really checks, and checks the two
-- S4 states that must never exist.
-- 1. It runs as store_api (owner, SECURITY DEFINER, 20261207250100), so RLS shows it only the store in
--    current_store_id(). Called with no store claims (postgres in a pgTAP file, service_role without the header)
--    it saw no rows and reported nothing, so a check could pass on an empty read. It now refuses that call (42501),
--    and the callers set the claims of the store they check (scripts/db/verify-integrity.sql, the tests' helper).
-- 2. New checks:
--    order_hold_past_phone_verified  an active order_hold whose order is past phone_verified (assignment, delivery,
--                                    refusal and cancel all end the hold, 20261214100500)
--    courier_outstanding_negative    an order line with more units received or marked not returned than went
--                                    out with the courier (order_courier_balances.outstanding_quantity < 0)
-- Body copied from 20261213210520; only the store guard and the last two blocks are new. Signature, SECURITY
-- DEFINER, search_path, owner and grants unchanged. No data changes: applies the same way to an empty database and
-- to one with rows.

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
    -- S4: an order hold ends when its order leaves phone_verified.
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
      AND o.status NOT IN ('pending', 'phone_verified')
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
$function$;
