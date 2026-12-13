-- Issue #301 (stock audit 2026-12-13, phase 1 "found, not fixed"): get_low_stock_signals read the store-wide
-- low_stock_threshold setting and the variant list with no store filter in the body. Today the store_api_scope
-- policies hide other stores' rows, because the function runs as its owner store_api (NOBYPASSRLS, set in
-- 20261207250100). That leaves the store filter depending on who owns the function. The body now filters both
-- reads by current_store_id() itself, so a change of owner or of SECURITY mode cannot apply one store's
-- threshold or variants to another. A call with no store context still reads nothing.
-- Body, signature, SECURITY DEFINER and search_path are copied from 20261213151200_open_holds_block_counter_sale_and_signals.sql;
-- only the two store_id lines are new. CREATE OR REPLACE keeps the owner (store_api) and the grants.
-- No data changes, so it applies the same way to an empty database and to one with rows.

CREATE OR REPLACE FUNCTION public.get_low_stock_signals(p_search text DEFAULT NULL::text, p_status text DEFAULT NULL::text)
 RETURNS TABLE(variant_id uuid, product_id uuid, product_title text, variant_sku text, barcode text, unit_of_measure text, on_hand numeric, reserved_quantity numeric, available_quantity numeric, threshold numeric, status text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_global_threshold numeric;
BEGIN
  SELECT NULLIF(ss.value, '')::numeric INTO v_global_threshold
  FROM public.store_settings ss WHERE ss.key = 'low_stock_threshold'
    AND ss.store_id = public.current_store_id();
  v_global_threshold := COALESCE(v_global_threshold, 10);
  RETURN QUERY
  WITH variant_avail AS (
    SELECT
      pv.id AS v_id,
      pv.product_id AS p_id,
      pv.sku AS v_sku,
      pv.unit_of_measure AS v_uom,
      pv.on_hand AS v_on_hand,
      COALESCE(r.reserved, 0)::numeric(12,3) AS v_reserved,
      GREATEST(0, pv.on_hand - COALESCE(r.reserved, 0))::numeric(12,3) AS v_available,
      COALESCE(pv.low_stock_threshold, v_global_threshold) AS v_thresh
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id
    LEFT JOIN (
      SELECT res.variant_id, SUM(res.quantity) AS reserved
      FROM public.reservations res
      WHERE res.status = 'active'
      GROUP BY res.variant_id
    ) r ON r.variant_id = pv.id
    WHERE pv.track_stock = true
      AND pv.store_id = public.current_store_id()
  )
  SELECT
    va.v_id,
    va.p_id,
    (SELECT pt.title FROM public.product_translations pt
     WHERE pt.product_id = va.p_id ORDER BY (pt.lang_code = 'az') DESC, pt.lang_code LIMIT 1),
    va.v_sku,
    (SELECT vb.barcode FROM public.variant_barcodes vb
     WHERE vb.variant_id = va.v_id ORDER BY vb.created_at LIMIT 1),
    va.v_uom,
    va.v_on_hand,
    va.v_reserved,
    va.v_available,
    va.v_thresh,
    CASE WHEN va.v_available <= 0 THEN 'out' ELSE 'low' END AS status
  FROM variant_avail va
  WHERE va.v_available <= va.v_thresh
    AND (p_status IS NULL
         OR (p_status = 'out' AND va.v_available <= 0)
         OR (p_status = 'low' AND va.v_available > 0))
    AND (p_search IS NULL OR char_length(trim(p_search)) = 0
         OR va.v_sku ILIKE '%' || trim(p_search) || '%'
         OR EXISTS (
              SELECT 1 FROM public.product_translations pt
              WHERE pt.product_id = va.p_id AND pt.title ILIKE '%' || trim(p_search) || '%'
            )
         OR EXISTS (
              SELECT 1 FROM public.variant_barcodes vb
              WHERE vb.variant_id = va.v_id AND vb.barcode ILIKE '%' || trim(p_search) || '%'
            ))
  ORDER BY (va.v_available <= 0) DESC, va.v_available ASC;
END;
$function$;
