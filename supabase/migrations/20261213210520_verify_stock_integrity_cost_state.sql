-- S3: the integrity check compares the cost state on variant_costs (running quantity, cached cost) with the
-- ledger, because cost rows are now written once in posting order and corrections write no movement.

CREATE OR REPLACE FUNCTION public.verify_stock_integrity()
 RETURNS TABLE(variant_id uuid, sku text, check_name text, expected_value numeric, actual_value numeric, diff numeric, details text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
BEGIN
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
  );
END;
$function$;
