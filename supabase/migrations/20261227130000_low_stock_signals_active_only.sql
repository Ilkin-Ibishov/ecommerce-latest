-- Issue #753: exclude hidden and archived products from get_low_stock_signals so non-active
-- items (e.g. duplicated/hidden drafts) do not raise low-stock or out-of-stock alerts.
-- Source: public.get_low_stock_signals from 20261213180000_low_stock_signals_store_filter.sql,
-- copied as is; only p.store_id = public.current_store_id() and p.status = 'active' are added.
-- CREATE OR REPLACE keeps the owner (store_api), signature, SECURITY DEFINER, search_path and grants.
-- No data changes: applies the same way to an empty database and to one with existing rows.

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
      AND p.store_id = public.current_store_id()
    LEFT JOIN (
      SELECT res.variant_id, SUM(res.quantity) AS reserved
      FROM public.reservations res
      WHERE res.status = 'active'
      GROUP BY res.variant_id
    ) r ON r.variant_id = pv.id
    WHERE pv.track_stock = true
      AND pv.store_id = public.current_store_id()
      AND p.status = 'active'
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
