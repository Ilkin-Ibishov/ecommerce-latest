-- Follow-up to #442. (1) Breaking boxes made before the window no longer cancels demand inside it: the boxes in stock
-- when the window began are taken as broken first. (2) Each box made counts as one sale, in proportion to the parts
-- not returned, so one large batch is enough data; a batch without a box row still counts as one.
-- Source: get_reorder_suggestions from 20261218140000_reorder_counts_assembly_demand.sql, copied as is;
-- only the assembly CTEs changed; signature, SECURITY DEFINER, search_path and grants unchanged; no data changes:
-- same result on an empty database and on one with rows, except for parts used in gift boxes.

CREATE OR REPLACE FUNCTION public.get_reorder_suggestions(p_window_days integer DEFAULT 28, p_target_days integer DEFAULT 60, p_min_sales integer DEFAULT 3)
 RETURNS TABLE(variant_id uuid, product_id uuid, product_title text, variant_sku text, barcode text, unit_of_measure text, supplier_id uuid, supplier_name text, supplier_contact text, on_hand numeric, reserved_quantity numeric, available_quantity numeric, units_sold_window numeric, sales_count integer, velocity numeric, days_of_cover numeric, suggested_qty numeric, has_enough_data boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
BEGIN
  RETURN QUERY
  WITH tx_net AS (
    SELECT
      sm.variant_id,
      COALESCE(sm.transaction_id::text, sm.reference_id) AS tx_id,
      -SUM(sm.quantity_delta) AS tx_units
    FROM public.stock_movements sm
    WHERE (sm.reason IN ('online_sale', 'counter_sale') OR (sm.reason = 'customer_return' AND sm.reference_type = 'order'))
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
       WHERE p.transaction_id = sm.transaction_id AND p.reason = 'assembly_produce'
         AND p.posting_date >= now() - (p_window_days || ' days')::interval) AS boxes
    FROM public.stock_movements sm
    WHERE sm.reason = 'assembly_consume'
      AND sm.posting_date >= now() - (p_window_days || ' days')::interval
    GROUP BY sm.variant_id, sm.transaction_id
  ),
  box_breaks AS (
    SELECT
      sm.variant_id AS box_id,
      -SUM(sm.quantity_delta) AS broken
    FROM public.stock_movements sm
    WHERE sm.reason = 'assembly_break' AND sm.quantity_delta < 0
      AND sm.posting_date >= now() - (p_window_days || ' days')::interval
    GROUP BY sm.variant_id
  ),
  box_fresh AS (
    SELECT
      bb.box_id,
      bb.broken,
      GREATEST(0, bb.broken - GREATEST(0, pv.on_hand - (
        SELECT COALESCE(SUM(w.quantity_delta), 0) FROM public.stock_movements w
        WHERE w.variant_id = bb.box_id
          AND w.posting_date >= now() - (p_window_days || ' days')::interval
      ))) AS fresh
    FROM box_breaks bb
    JOIN public.product_variants pv ON pv.id = bb.box_id
  ),
  part_returns AS (
    SELECT
      sm.variant_id,
      ROUND(SUM(CASE WHEN bf.box_id IS NULL THEN sm.quantity_delta
                     ELSE sm.quantity_delta * bf.fresh / bf.broken END), 3) AS returned
    FROM public.stock_movements sm
    LEFT JOIN public.stock_movements box
      ON box.transaction_id = sm.transaction_id AND box.reason = 'assembly_break' AND box.quantity_delta < 0
    LEFT JOIN box_fresh bf ON bf.box_id = box.variant_id
    WHERE sm.reason = 'assembly_break' AND sm.quantity_delta > 0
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
    JOIN public.counter_sales cs ON cs.id = csl.sale_id
    WHERE cs.status = 'needs_owner'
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
    WHERE pv.track_stock = true
  ),
  recent_suppliers AS (
    SELECT DISTINCT ON (grl.variant_id)
      grl.variant_id,
      gr.supplier_id,
      s.name AS sup_name,
      s.contact_info AS sup_contact
    FROM public.goods_receipt_lines grl
    JOIN public.goods_receipts gr ON gr.id = grl.receipt_id
    LEFT JOIN public.suppliers s ON s.id = gr.supplier_id
    WHERE gr.status = 'posted'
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
    JOIN public.products p ON p.id = pv.product_id
    JOIN variant_sales vs ON vs.v_id = pv.id
    LEFT JOIN recent_suppliers rs ON rs.variant_id = pv.id
    LEFT JOIN (
      SELECT res.variant_id, SUM(res.quantity) AS reserved
      FROM public.reservations res
      WHERE res.status = 'active'
      GROUP BY res.variant_id
    ) r ON r.variant_id = pv.id
    WHERE pv.track_stock = true
      AND vs.total_sold > 0
  )
  SELECT
    c.v_id,
    c.p_id,
    (SELECT pt.title FROM public.product_translations pt
     WHERE pt.product_id = c.p_id ORDER BY (pt.lang_code = 'az') DESC, pt.lang_code LIMIT 1),
    c.v_sku,
    (SELECT vb.barcode FROM public.variant_barcodes vb
     WHERE vb.variant_id = c.v_id ORDER BY vb.created_at LIMIT 1),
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
