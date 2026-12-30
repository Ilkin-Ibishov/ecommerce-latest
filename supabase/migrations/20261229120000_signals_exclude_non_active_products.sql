-- Issue #753: exclude archived products (products.status <> 'archived') and archived variants
-- (product_variants.archived_at IS NOT NULL) from get_low_stock_signals and get_reorder_suggestions.
-- Hidden products (status = 'hidden') stay included because they are still sold at the counter, in
-- phone orders, and as gift box parts (docs/rules/02-catalog-and-prices.md, docs/rules/11-bundles.md).
--
-- Latest sources (signatures, RETURNS TABLE columns, SECURITY DEFINER, search_path, owner store_api, grants preserved):
--   get_low_stock_signals:   20261213180000_low_stock_signals_store_filter.sql
--   get_reorder_suggestions: 20261227010100_report_rpcs_explicit_store_filter.sql
--
-- Also aligns get_low_stock_signals with explicit v_store_id := public.current_store_id() filtering on
-- products, reservations, product_translations, and variant_barcodes (matching DB-01 / #738).
-- Length note (AGENTS.md 200-line rule): one atomic migration replaces both signal RPCs verbatim from
-- their latest definitions (get_reorder_suggestions alone is ~190 lines).
-- No data changes: applies cleanly to both an empty database and one with existing rows.

CREATE OR REPLACE FUNCTION public.get_low_stock_signals(p_search text DEFAULT NULL::text, p_status text DEFAULT NULL::text)
 RETURNS TABLE(variant_id uuid, product_id uuid, product_title text, variant_sku text, barcode text, unit_of_measure text, on_hand numeric, reserved_quantity numeric, available_quantity numeric, threshold numeric, status text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_store_id uuid := public.current_store_id();
  v_global_threshold numeric;
BEGIN
  SELECT NULLIF(ss.value, '')::numeric INTO v_global_threshold
  FROM public.store_settings ss WHERE ss.key = 'low_stock_threshold'
    AND ss.store_id = v_store_id;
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
    JOIN public.products p ON p.id = pv.product_id AND p.store_id = v_store_id
    LEFT JOIN (
      SELECT res.variant_id, SUM(res.quantity) AS reserved
      FROM public.reservations res
      WHERE res.store_id = v_store_id
        AND res.status = 'active'
      GROUP BY res.variant_id
    ) r ON r.variant_id = pv.id
    WHERE pv.track_stock = true
      AND pv.store_id = v_store_id
      AND pv.archived_at IS NULL
      AND p.status <> 'archived'
  )
  SELECT
    va.v_id,
    va.p_id,
    (SELECT pt.title FROM public.product_translations pt
     WHERE pt.product_id = va.p_id AND pt.store_id = v_store_id
     ORDER BY (pt.lang_code = 'az') DESC, pt.lang_code LIMIT 1),
    va.v_sku,
    (SELECT vb.barcode FROM public.variant_barcodes vb
     WHERE vb.variant_id = va.v_id AND vb.store_id = v_store_id
     ORDER BY vb.created_at LIMIT 1),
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
              WHERE pt.product_id = va.p_id AND pt.store_id = v_store_id
                AND pt.title ILIKE '%' || trim(p_search) || '%'
            )
         OR EXISTS (
              SELECT 1 FROM public.variant_barcodes vb
              WHERE vb.variant_id = va.v_id AND vb.store_id = v_store_id
                AND vb.barcode ILIKE '%' || trim(p_search) || '%'
            ))
  ORDER BY (va.v_available <= 0) DESC, va.v_available ASC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_reorder_suggestions(
  p_window_days integer DEFAULT 28,
  p_target_days integer DEFAULT 60,
  p_min_sales   integer DEFAULT 3
)
RETURNS TABLE(variant_id uuid, product_id uuid, product_title text, variant_sku text, barcode text, unit_of_measure text, supplier_id uuid, supplier_name text, supplier_contact text, on_hand numeric, reserved_quantity numeric, available_quantity numeric, units_sold_window numeric, sales_count integer, velocity numeric, days_of_cover numeric, suggested_qty numeric, has_enough_data boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_store_id uuid := public.current_store_id();
BEGIN
  RETURN QUERY
  WITH tx_net AS (
    SELECT
      sm.variant_id,
      COALESCE(sm.transaction_id::text, sm.reference_id) AS tx_id,
      -SUM(sm.quantity_delta) AS tx_units
    FROM public.stock_movements sm
    WHERE sm.store_id = v_store_id
      AND (sm.reason IN ('online_sale', 'counter_sale') OR (sm.reason = 'customer_return' AND sm.reference_type = 'order'))
      AND sm.posting_date >= now() - (p_window_days || ' days')::interval
    GROUP BY sm.variant_id, COALESCE(sm.transaction_id::text, sm.reference_id)
    HAVING -SUM(sm.quantity_delta) > 0
  ),
  sales_movements AS (
    SELECT
      tn.variant_id,
      SUM(tn.tx_units) AS net_sold,
      COUNT(DISTINCT tn.tx_id)::integer AS tx_count
    FROM tx_net tn
    GROUP BY tn.variant_id
  ),
  part_use AS (
    SELECT
      sm.variant_id,
      sm.transaction_id,
      -SUM(sm.quantity_delta) AS used,
      (SELECT COALESCE(SUM(p.quantity_delta), 0) FROM public.stock_movements p
       WHERE p.store_id = v_store_id
         AND p.transaction_id = sm.transaction_id AND p.reason = 'assembly_produce'
         AND p.posting_date >= now() - (p_window_days || ' days')::interval) AS boxes
    FROM public.stock_movements sm
    WHERE sm.store_id = v_store_id
      AND sm.reason = 'assembly_consume'
      AND sm.posting_date >= now() - (p_window_days || ' days')::interval
    GROUP BY sm.variant_id, sm.transaction_id
  ),
  box_breaks AS (
    SELECT
      sm.transaction_id,
      -sm.quantity_delta AS broken,
      GREATEST(0, -sm.quantity_delta - GREATEST(0, (
        SELECT pv.on_hand - SUM(w.quantity_delta)
               + COALESCE(SUM(w.quantity_delta) FILTER (WHERE w.reason <> 'assembly_produce' AND w.posting_date < sm.posting_date), 0)
        FROM public.product_variants pv
        JOIN public.stock_movements w ON w.variant_id = pv.id AND w.store_id = v_store_id
        WHERE pv.id = sm.variant_id
          AND pv.store_id = v_store_id
          AND w.posting_date >= now() - (p_window_days || ' days')::interval
        GROUP BY pv.on_hand
      ))) AS fresh
    FROM public.stock_movements sm
    WHERE sm.store_id = v_store_id
      AND sm.reason = 'assembly_break' AND sm.quantity_delta < 0
      AND sm.posting_date >= now() - (p_window_days || ' days')::interval
  ),
  part_returns AS (
    SELECT
      sm.variant_id,
      ROUND(SUM(CASE WHEN bb.transaction_id IS NULL THEN sm.quantity_delta
                     ELSE sm.quantity_delta * bb.fresh / bb.broken END), 3) AS returned
    FROM public.stock_movements sm
    LEFT JOIN box_breaks bb ON bb.transaction_id = sm.transaction_id
    WHERE sm.store_id = v_store_id
      AND sm.reason = 'assembly_break' AND sm.quantity_delta > 0
      AND sm.posting_date >= now() - (p_window_days || ' days')::interval
    GROUP BY sm.variant_id
  ),
  assembly_net AS (
    SELECT
      pu.variant_id,
      SUM(pu.used) - COALESCE(MAX(pr.returned), 0) AS net_used,
      GREATEST(COUNT(*), ROUND(SUM(pu.boxes) * (SUM(pu.used) - COALESCE(MAX(pr.returned), 0)) / SUM(pu.used)))::integer AS batch_count
    FROM part_use pu
    LEFT JOIN part_returns pr ON pr.variant_id = pu.variant_id
    GROUP BY pu.variant_id
    HAVING SUM(pu.used) - COALESCE(MAX(pr.returned), 0) > 0
  ),
  pending_needs_owner AS (
    SELECT
      csl.variant_id,
      SUM(csl.quantity) AS pending_sold,
      COUNT(DISTINCT cs.id)::integer AS pending_tx_count
    FROM public.counter_sale_lines csl
    JOIN public.counter_sales cs ON cs.id = csl.sale_id AND cs.store_id = v_store_id
    WHERE csl.store_id = v_store_id
      AND cs.status = 'needs_owner'
      AND cs.sold_at >= now() - (p_window_days || ' days')::interval
    GROUP BY csl.variant_id
  ),
  variant_sales AS (
    SELECT
      pv.id AS v_id,
      COALESCE(sm.net_sold, 0) + COALESCE(pno.pending_sold, 0) + COALESCE(an.net_used, 0) AS total_sold,
      COALESCE(sm.tx_count, 0) + COALESCE(pno.pending_tx_count, 0) + COALESCE(an.batch_count, 0) AS total_tx
    FROM public.product_variants pv
    LEFT JOIN sales_movements sm ON sm.variant_id = pv.id
    LEFT JOIN pending_needs_owner pno ON pno.variant_id = pv.id
    LEFT JOIN assembly_net an ON an.variant_id = pv.id
    WHERE pv.store_id = v_store_id
      AND pv.track_stock = true
      AND pv.archived_at IS NULL
  ),
  recent_suppliers AS (
    SELECT DISTINCT ON (grl.variant_id)
      grl.variant_id,
      gr.supplier_id,
      s.name AS sup_name,
      s.contact_info AS sup_contact
    FROM public.goods_receipt_lines grl
    JOIN public.goods_receipts gr ON gr.id = grl.receipt_id AND gr.store_id = v_store_id
    LEFT JOIN public.suppliers s ON s.id = gr.supplier_id AND s.store_id = v_store_id
    WHERE grl.store_id = v_store_id
      AND gr.status = 'posted'
    ORDER BY grl.variant_id, gr.posting_date DESC
  ),
  calculated AS (
    SELECT
      pv.id AS v_id,
      pv.product_id AS p_id,
      pv.sku AS v_sku,
      pv.unit_of_measure AS v_uom,
      pv.on_hand AS v_on_hand,
      COALESCE(r.reserved, 0)::numeric(12,3) AS v_reserved,
      (pv.on_hand - COALESCE(r.reserved, 0))::numeric(12,3) AS v_available,
      vs.total_sold AS v_sold,
      vs.total_tx AS v_sales_count,
      ROUND(vs.total_sold::numeric / p_window_days::numeric, 4) AS v_velocity,
      rs.supplier_id AS sup_id,
      rs.sup_name AS sup_name,
      rs.sup_contact AS sup_contact
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id AND p.store_id = v_store_id
    JOIN variant_sales vs ON vs.v_id = pv.id
    LEFT JOIN recent_suppliers rs ON rs.variant_id = pv.id
    LEFT JOIN (
      SELECT res.variant_id, SUM(res.quantity) AS reserved
      FROM public.reservations res
      WHERE res.store_id = v_store_id
        AND res.status = 'active'
      GROUP BY res.variant_id
    ) r ON r.variant_id = pv.id
    WHERE pv.store_id = v_store_id
      AND pv.track_stock = true
      AND pv.archived_at IS NULL
      AND p.status <> 'archived'
      AND vs.total_sold > 0
  )
  SELECT
    c.v_id,
    c.p_id,
    (SELECT pt.title FROM public.product_translations pt
     WHERE pt.product_id = c.p_id AND pt.store_id = v_store_id
     ORDER BY (pt.lang_code = 'az') DESC, pt.lang_code LIMIT 1),
    c.v_sku,
    (SELECT vb.barcode FROM public.variant_barcodes vb
     WHERE vb.variant_id = c.v_id AND vb.store_id = v_store_id
     ORDER BY vb.created_at LIMIT 1),
    c.v_uom,
    c.sup_id,
    c.sup_name,
    c.sup_contact,
    c.v_on_hand,
    c.v_reserved,
    c.v_available,
    c.v_sold,
    c.v_sales_count,
    c.v_velocity,
    CASE WHEN c.v_velocity > 0 THEN ROUND(GREATEST(0, c.v_available) / c.v_velocity, 1) ELSE NULL END,
    CASE
      WHEN c.v_sales_count >= p_min_sales THEN
        GREATEST(0, CEIL(p_target_days * c.v_velocity - c.v_available))
      ELSE NULL
    END,
    (c.v_sales_count >= p_min_sales)
  FROM calculated c
  WHERE c.v_velocity > 0
    AND (c.v_available <= 0 OR (c.v_available / c.v_velocity) < p_target_days)
  ORDER BY c.sup_name ASC NULLS LAST, (c.v_sales_count >= p_min_sales) DESC, c.v_available ASC;
END;
$function$;
