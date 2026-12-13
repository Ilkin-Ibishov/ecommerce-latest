-- Stock audit 2026-12-13, AR-07: an active reservation holds its stock until a person fulfils or releases it.
-- Business rule §1: nothing expires by itself. Before this, every availability check skipped holds whose
-- expires_at had passed, so a deposit hold silently stopped protecting the item on its date and the item could be
-- sold to someone else. expires_at stays as the "hold until" date the owner sees; reservations_view still shows
-- such a hold as 'expired' so the owner can decide, but nothing changes on its own.
-- Bodies, SECURITY DEFINER, search_path and owners come from pg_get_functiondef after 20261208160000.
-- Only the expires_at predicate changes. Grants stay as they are. No data changes, so it applies the same way to an
-- empty database and to one with rows.
-- This file: get_reorder_suggestions and the product_variant_availability view (same columns and types,
-- security_invoker kept).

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
      COALESCE(sm.net_sold, 0) + COALESCE(pno.pending_sold, 0) AS total_sold,
      COALESCE(sm.tx_count, 0) + COALESCE(pno.pending_tx_count, 0) AS total_tx
    FROM public.product_variants pv
    LEFT JOIN sales_movements sm ON sm.variant_id = pv.id
    LEFT JOIN pending_needs_owner pno ON pno.variant_id = pv.id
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

CREATE OR REPLACE VIEW public.product_variant_availability WITH (security_invoker = true) AS
SELECT pv.id AS variant_id,
    pv.product_id,
    pv.sku,
    pv.price,
    pv.on_hand,
    COALESCE(r.active_reserved, 0::numeric)::numeric(12,3) AS reserved_quantity,
        CASE
            WHEN pv.track_stock = false THEN NULL::numeric
            ELSE GREATEST(0::numeric, pv.on_hand - COALESCE(r.active_reserved, 0::numeric))
        END::numeric(12,3) AS available_quantity,
        CASE
            WHEN pv.track_stock = false THEN 0::numeric(12,3)
            ELSE GREATEST(0::numeric, COALESCE(r.active_reserved, 0::numeric) - pv.on_hand)::numeric(12,3)
        END AS deficit_quantity,
    pv.track_stock
   FROM product_variants pv
     LEFT JOIN ( SELECT reservations.variant_id,
            sum(reservations.quantity) AS active_reserved
           FROM reservations
          WHERE reservations.status = 'active'::text
          GROUP BY reservations.variant_id) r ON r.variant_id = pv.id;
