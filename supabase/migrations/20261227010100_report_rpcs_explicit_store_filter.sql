-- Issue #738 (DB-01): add explicit current_store_id() store filtering inside the bodies of all six
-- remaining SECURITY DEFINER report RPCs, matching get_low_stock_signals (20261213180000, #301).
-- Today all six already run as store_api (NOBYPASSRLS, set in 20261207250100 / 20261214120400), so
-- store_api_scope RLS already hides other stores' rows; adding explicit store_id filters removes the
-- reliance on owner/SECURITY mode and keeps a no-context call returning zero rows (never falling back
-- to default_store_id()).
-- Latest sources (signatures, SECURITY DEFINER, search_path, owner store_api, and grants preserved):
--   get_dashboard_summary:    20261224150100_dashboard_summary_inline_paid_totals.sql
--   get_store_metrics_orders: 20261205120200_store_metrics_orders_rpc.sql (+ 20261207250100)
--   get_loss_report:          20261216110400_s11_void_debt_loss.sql
--   get_dead_stock_signals:   20261130061537_remote_schema.sql (+ search_path from snapshot)
--   get_margin_report:        20261216130300_margin_report_returned_services.sql
--   get_reorder_suggestions:  20261219110000_reorder_box_breaks_and_box_count.sql
-- Length note (AGENTS.md 200-line rule): one atomic DB-01 migration replaces all six report RPCs
-- verbatim from their latest definitions (get_dashboard_summary alone is ~245 lines).
-- No data changes: applies the same way to an empty database and to one with rows.

CREATE OR REPLACE FUNCTION public.get_dashboard_summary(
  p_from         timestamptz,
  p_to           timestamptz,
  p_compare_from timestamptz,
  p_compare_to   timestamptz,
  p_tz           text DEFAULT 'Asia/Baku'
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH store_ctx AS (
    SELECT public.current_store_id() AS store_id
  ),
  current_orders AS (
    SELECT
      COALESCE(SUM(o.subtotal_azn - COALESCE(o.discount_azn, 0))
        FILTER (WHERE o.status NOT IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status)), 0)::numeric(14, 2) AS revenue,
      COUNT(*)::bigint AS order_count,
      COUNT(*) FILTER (WHERE o.status NOT IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status))::bigint AS revenue_order_count,
      COUNT(*) FILTER (WHERE o.status = 'pending'::public.order_status)::bigint AS pending_count,
      COUNT(*) FILTER (WHERE o.status = 'cancelled'::public.order_status)::bigint AS cancelled_count
    FROM public.orders o
    CROSS JOIN store_ctx sc
    WHERE o.store_id = sc.store_id
      AND o.created_at >= p_from AND o.created_at <= p_to
  ),
  previous_orders AS (
    SELECT
      COALESCE(SUM(o.subtotal_azn - COALESCE(o.discount_azn, 0))
        FILTER (WHERE o.status NOT IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status)), 0)::numeric(14, 2) AS revenue,
      COUNT(*)::bigint AS order_count,
      COUNT(*) FILTER (WHERE o.status NOT IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status))::bigint AS revenue_order_count,
      COUNT(*) FILTER (WHERE o.status = 'pending'::public.order_status)::bigint AS pending_count,
      COUNT(*) FILTER (WHERE o.status = 'cancelled'::public.order_status)::bigint AS cancelled_count
    FROM public.orders o
    CROSS JOIN store_ctx sc
    WHERE o.store_id = sc.store_id
      AND o.created_at >= p_compare_from AND o.created_at <= p_compare_to
  ),
  current_customers AS (
    SELECT COUNT(*)::bigint AS cnt
    FROM public.users u
    CROSS JOIN store_ctx sc
    WHERE u.store_id = sc.store_id
      AND u.created_at >= p_from AND u.created_at <= p_to
  ),
  previous_customers AS (
    SELECT COUNT(*)::bigint AS cnt
    FROM public.users u
    CROSS JOIN store_ctx sc
    WHERE u.store_id = sc.store_id
      AND u.created_at >= p_compare_from AND u.created_at <= p_compare_to
  ),
  current_coupons AS (
    SELECT COUNT(*)::bigint AS cnt
    FROM public.coupon_usages cu
    CROSS JOIN store_ctx sc
    WHERE cu.store_id = sc.store_id
      AND cu.created_at >= p_from AND cu.created_at <= p_to
  ),
  daily_rev AS (
    SELECT
      to_char((o.created_at AT TIME ZONE COALESCE(NULLIF(p_tz, ''), 'Asia/Baku'))::date, 'YYYY-MM-DD') AS day,
      COALESCE(SUM(o.subtotal_azn - COALESCE(o.discount_azn, 0)), 0)::numeric(14, 2) AS revenue
    FROM public.orders o
    CROSS JOIN store_ctx sc
    WHERE o.store_id = sc.store_id
      AND o.created_at >= p_from AND o.created_at <= p_to
      AND o.status NOT IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status)
    GROUP BY 1
    ORDER BY 1
  ),
  status_counts AS (
    SELECT o.status::text AS status, COUNT(*)::bigint AS count
    FROM public.orders o
    CROSS JOIN store_ctx sc
    WHERE o.store_id = sc.store_id
    GROUP BY o.status
    ORDER BY COUNT(*) DESC, o.status::text ASC
  ),
  revenue_items_base AS (
    SELECT
      o.id AS order_id,
      o.discount_azn,
      oi.id AS item_id,
      oi.product_id,
      oi.product_title_snapshot,
      oi.quantity,
      oi.line_total,
      (p.kind IS DISTINCT FROM 'bundle') AS eligible
    FROM public.orders o
    CROSS JOIN store_ctx sc
    JOIN public.order_items oi ON oi.order_id = o.id AND oi.store_id = o.store_id
    LEFT JOIN public.product_variants pv
      ON COALESCE(o.discount_azn, 0) > 0 AND oi.product_id IS NULL AND pv.id = oi.variant_id AND pv.store_id = o.store_id
    LEFT JOIN public.products p
      ON COALESCE(o.discount_azn, 0) > 0 AND p.id = COALESCE(oi.product_id, pv.product_id) AND p.store_id = o.store_id
    WHERE o.store_id = sc.store_id
      AND o.created_at >= p_from AND o.created_at <= p_to
      AND o.status NOT IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status)
  ),
  revenue_items_ranked AS (
    SELECT
      b.order_id,
      b.item_id,
      b.line_total,
      row_number() OVER (PARTITION BY b.order_id ORDER BY b.line_total DESC, b.item_id ASC) AS rn,
      count(*) OVER (PARTITION BY b.order_id) AS n,
      sum(b.line_total) OVER (PARTITION BY b.order_id) AS base,
      LEAST(COALESCE(b.discount_azn, 0), sum(b.line_total) OVER (PARTITION BY b.order_id)) AS disc
    FROM revenue_items_base b
    WHERE COALESCE(b.discount_azn, 0) > 0
      AND b.eligible
      AND b.line_total > 0
  ),
  revenue_items_shares AS (
    SELECT
      r.order_id,
      r.item_id,
      r.rn,
      r.n,
      r.disc,
      CASE WHEN r.rn < r.n THEN round(r.disc * r.line_total / r.base, 2) END AS prelim_share
    FROM revenue_items_ranked r
  ),
  revenue_items_final_shares AS (
    SELECT
      s.item_id,
      CASE
        WHEN s.rn = s.n THEN s.disc - COALESCE(sum(s.prelim_share) FILTER (WHERE s.rn < s.n) OVER (PARTITION BY s.order_id), 0)
        ELSE s.prelim_share
      END AS share
    FROM revenue_items_shares s
  ),
  revenue_items AS (
    SELECT
      b.product_id,
      b.product_title_snapshot,
      b.quantity,
      (b.line_total - COALESCE(fs.share, 0))::numeric(12, 2) AS line_total
    FROM revenue_items_base b
    LEFT JOIN revenue_items_final_shares fs ON fs.item_id = b.item_id
  ),
  top_prod_agg AS (
    SELECT
      COALESCE(ri.product_id::text, 'snapshot:' || ri.product_title_snapshot) AS item_key,
      ri.product_id,
      MAX(ri.product_title_snapshot) AS title,
      SUM(ri.quantity)::bigint AS units,
      SUM(ri.line_total)::numeric(14, 2) AS revenue
    FROM revenue_items ri
    GROUP BY 1, 2
    ORDER BY SUM(ri.line_total) DESC, 1 ASC
    LIMIT 5
  ),
  top_prod_with_img AS (
    SELECT tp.item_key AS product_id, tp.title, tp.units, tp.revenue, img.url AS image
    FROM top_prod_agg tp
    CROSS JOIN store_ctx sc
    LEFT JOIN LATERAL (
      SELECT pi.url FROM public.product_images pi
      WHERE pi.product_id = tp.product_id
        AND pi.store_id = sc.store_id
      ORDER BY pi.sort_order ASC, pi.id ASC
      LIMIT 1
    ) img ON tp.product_id IS NOT NULL
    ORDER BY tp.revenue DESC, tp.item_key ASC
  ),
  cat_rev AS (
    SELECT pcat.category_id, COALESCE(ct.title, 'Other') AS title, SUM(ri.line_total)::numeric(14, 2) AS revenue
    FROM revenue_items ri
    CROSS JOIN store_ctx sc
    JOIN LATERAL (
      SELECT pc.category_id FROM public.product_categories pc
      WHERE pc.product_id = ri.product_id
        AND pc.store_id = sc.store_id
      ORDER BY pc.category_id ASC
      LIMIT 1
    ) pcat ON ri.product_id IS NOT NULL
    LEFT JOIN LATERAL (
      SELECT c.title FROM public.category_translations c
      WHERE c.category_id = pcat.category_id
        AND c.store_id = sc.store_id
      ORDER BY (c.lang_code = 'az') DESC, c.lang_code ASC
      LIMIT 1
    ) ct ON true
    GROUP BY pcat.category_id, COALESCE(ct.title, 'Other')
    ORDER BY SUM(ri.line_total) DESC, pcat.category_id ASC
    LIMIT 8
  ),
  recent_ord AS (
    SELECT o.id, o.status::text AS status, o.total_azn, o.customer_name, o.customer_phone, o.created_at
    FROM public.orders o
    CROSS JOIN store_ctx sc
    WHERE o.store_id = sc.store_id
    ORDER BY o.created_at DESC, o.id DESC
    LIMIT 10
  ),
  low_stock AS (
    SELECT p.id, p.stock, COALESCE(pt.title, 'Unknown') AS title, img.url AS image
    FROM public.products p
    CROSS JOIN store_ctx sc
    LEFT JOIN LATERAL (
      SELECT t.title FROM public.product_translations t
      WHERE t.product_id = p.id
        AND t.store_id = p.store_id
      ORDER BY (t.lang_code = 'az') DESC, t.lang_code ASC
      LIMIT 1
    ) pt ON true
    LEFT JOIN LATERAL (
      SELECT pi.url FROM public.product_images pi
      WHERE pi.product_id = p.id
        AND pi.store_id = p.store_id
      ORDER BY pi.sort_order ASC, pi.id ASC
      LIMIT 1
    ) img ON true
    WHERE p.store_id = sc.store_id
      AND p.stock < 10
    ORDER BY p.stock ASC, p.id ASC
    LIMIT 10
  )
  SELECT jsonb_build_object(
    'current', (SELECT jsonb_build_object(
      'revenue', co.revenue, 'order_count', co.order_count, 'revenue_order_count', co.revenue_order_count,
      'pending_count', co.pending_count, 'cancelled_count', co.cancelled_count,
      'new_customers', cc.cnt, 'coupon_usages', cu.cnt
    ) FROM current_orders co, current_customers cc, current_coupons cu),
    'previous', (SELECT jsonb_build_object(
      'revenue', po.revenue, 'order_count', po.order_count, 'revenue_order_count', po.revenue_order_count,
      'pending_count', po.pending_count, 'cancelled_count', po.cancelled_count, 'new_customers', pc.cnt
    ) FROM previous_orders po, previous_customers pc),
    'daily_revenue', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object('date', d.day, 'revenue', d.revenue) ORDER BY d.day) FROM daily_rev d),
      '[]'::jsonb
    ),
    'status_breakdown', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object('status', s.status, 'count', s.count) ORDER BY s.count DESC, s.status ASC) FROM status_counts s),
      '[]'::jsonb
    ),
    'top_products', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object('product_id', tp.product_id, 'title', tp.title, 'units', tp.units, 'revenue', tp.revenue, 'image', tp.image)
        ORDER BY tp.revenue DESC, tp.product_id ASC) FROM top_prod_with_img tp),
      '[]'::jsonb
    ),
    'revenue_by_category', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object('category_id', cr.category_id, 'title', cr.title, 'revenue', cr.revenue)
        ORDER BY cr.revenue DESC, cr.category_id ASC) FROM cat_rev cr),
      '[]'::jsonb
    ),
    'recent_orders', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object('id', r.id, 'status', r.status, 'total_azn', r.total_azn,
        'customer_name', r.customer_name, 'customer_phone', r.customer_phone, 'created_at', r.created_at)
        ORDER BY r.created_at DESC, r.id DESC) FROM recent_ord r),
      '[]'::jsonb
    ),
    'low_stock_products', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object('id', ls.id, 'stock', ls.stock, 'title', ls.title, 'image', ls.image)
        ORDER BY ls.stock ASC, ls.id ASC) FROM low_stock ls),
      '[]'::jsonb
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.get_store_metrics_orders(
  p_from timestamptz,
  p_to   timestamptz
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'order_count', COUNT(*)::bigint,
    'revenue_total', COALESCE(
      SUM(o.subtotal_azn - COALESCE(o.discount_azn, 0))
        FILTER (WHERE o.status NOT IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status)),
      0
    )::numeric(14, 2)
  )
  FROM public.orders o
  WHERE o.store_id = (SELECT public.current_store_id())
    AND o.created_at >= p_from
    AND o.created_at <= p_to;
$$;

REVOKE ALL ON FUNCTION public.get_store_metrics_orders(timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_store_metrics_orders(timestamptz, timestamptz) TO service_role, store_api;

CREATE OR REPLACE FUNCTION public.get_loss_report(p_from date, p_to date)
RETURNS TABLE(actor_id uuid, kind text, reason text, units numeric, value numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH bounds AS (
    SELECT (p_from::timestamp AT TIME ZONE 'Asia/Baku') AS t0,
           ((p_to + 1)::timestamp AT TIME ZONE 'Asia/Baku') AS t1,
           public.current_store_id() AS store_id
  ), moves AS (
    SELECT sm.actor_id,
      CASE
        WHEN sm.reason = 'damage_write_off' THEN 'write_off'
        WHEN sm.reference_type = 'counter_sale' THEN 'till_correction'
        WHEN sm.quantity_delta < 0 THEN 'stocktake_down'
        ELSE 'stocktake_up'
      END AS kind,
      CASE WHEN sm.reason = 'damage_write_off' THEN
        CASE WHEN btrim(split_part(COALESCE(sm.note, ''), ':', 1))
                  IN ('damaged', 'faulty', 'lost', 'expired', 'sample_gift', 'personal_use', 'decor')
             THEN btrim(split_part(sm.note, ':', 1)) ELSE 'other' END
      END AS reason,
      abs(sm.quantity_delta) AS units,
      COALESCE(smc.total_cost, 0) AS value
    FROM public.stock_movements sm
    CROSS JOIN bounds b
    LEFT JOIN public.stock_movement_costs smc ON smc.movement_id = sm.id AND smc.store_id = b.store_id
    WHERE sm.store_id = b.store_id
      AND sm.posting_date >= b.t0 AND sm.posting_date < b.t1
      AND (sm.reason = 'damage_write_off'
           OR (sm.reason = 'stocktake_correction' AND sm.reference_type IN ('counter_sale', 'stocktake')))
  ), voids AS (
    SELECT cs.cashier_id AS actor_id, 'void'::text AS kind, NULL::text AS reason,
      (SELECT COALESCE(sum(csl.quantity), 0)
       FROM public.counter_sale_lines csl
       WHERE csl.sale_id = cs.id AND csl.store_id = b.store_id)::numeric AS units,
      cs.total_amount AS value
    FROM public.counter_sales cs
    CROSS JOIN bounds b
    WHERE cs.store_id = b.store_id
      AND cs.status = 'voided' AND cs.voided_at >= b.t0 AND cs.voided_at < b.t1
  ), courier AS (
    SELECT NULL::uuid AS actor_id,
      CASE WHEN e.kind = 'waived' THEN 'courier_waived' ELSE 'courier_not_returned' END AS kind,
      NULL::text AS reason,
      COALESCE(e.quantity, 0)::numeric AS units,
      e.amount AS value
    FROM public.order_courier_events e
    CROSS JOIN bounds b
    WHERE e.store_id = b.store_id
      AND e.kind IN ('not_returned', 'waived') AND e.created_at >= b.t0 AND e.created_at < b.t1
  ), all_rows AS (
    SELECT m.actor_id, m.kind, m.reason, m.units, m.value FROM moves m
    UNION ALL SELECT v.actor_id, v.kind, v.reason, v.units, v.value FROM voids v
    UNION ALL SELECT c.actor_id, c.kind, c.reason, c.units, c.value FROM courier c
  )
  SELECT a.actor_id, a.kind, a.reason, sum(a.units), sum(a.value)
  FROM all_rows a
  GROUP BY a.actor_id, a.kind, a.reason
  ORDER BY a.actor_id NULLS LAST, a.kind, a.reason NULLS FIRST;
$function$;

CREATE OR REPLACE FUNCTION public.get_dead_stock_signals(
  p_days integer DEFAULT 90
)
RETURNS TABLE (
  variant_id               uuid,
  product_id               uuid,
  product_title            text,
  variant_sku              text,
  barcode                  text,
  unit_of_measure          text,
  on_hand                  numeric,
  days_since_last_sale     integer,
  days_since_first_receipt integer,
  unit_cost                numeric,
  capital_tied_up          numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_store_id uuid := public.current_store_id();
BEGIN
  RETURN QUERY
  WITH first_receipts AS (
    SELECT sm.variant_id, MIN(sm.posting_date) AS first_received
    FROM public.stock_movements sm
    WHERE sm.store_id = v_store_id
    GROUP BY sm.variant_id
  ),
  trailing_sales AS (
    SELECT
      sub.variant_id,
      SUM(sub.tx_units) AS net_units,
      MAX(sub.tx_sale_date) AS last_sale_date
    FROM (
      SELECT
        sm.variant_id,
        COALESCE(sm.transaction_id::text, sm.reference_id) AS tx_id,
        -SUM(sm.quantity_delta) AS tx_units,
        MAX(CASE WHEN sm.reason IN ('online_sale', 'counter_sale') AND sm.quantity_delta < 0 THEN sm.posting_date END) AS tx_sale_date
      FROM public.stock_movements sm
      WHERE sm.store_id = v_store_id
        AND (sm.reason IN ('online_sale', 'counter_sale') OR (sm.reason = 'customer_return' AND sm.reference_type = 'order'))
        AND sm.posting_date >= now() - (p_days || ' days')::interval
      GROUP BY sm.variant_id, COALESCE(sm.transaction_id::text, sm.reference_id)
      HAVING -SUM(sm.quantity_delta) > 0
    ) sub
    GROUP BY sub.variant_id
  ),
  lifetime_last_sale AS (
    SELECT
      sub.variant_id,
      MAX(sub.tx_sale_date) AS last_sale_date
    FROM (
      SELECT
        sm.variant_id,
        COALESCE(sm.transaction_id::text, sm.reference_id) AS tx_id,
        -SUM(sm.quantity_delta) AS tx_units,
        MAX(CASE WHEN sm.reason IN ('online_sale', 'counter_sale') AND sm.quantity_delta < 0 THEN sm.posting_date END) AS tx_sale_date
      FROM public.stock_movements sm
      WHERE sm.store_id = v_store_id
        AND (sm.reason IN ('online_sale', 'counter_sale') OR (sm.reason = 'customer_return' AND sm.reference_type = 'order'))
      GROUP BY sm.variant_id, COALESCE(sm.transaction_id::text, sm.reference_id)
      HAVING -SUM(sm.quantity_delta) > 0
    ) sub
    GROUP BY sub.variant_id
  )
  SELECT
    pv.id,
    pv.product_id,
    (SELECT pt.title FROM public.product_translations pt
     WHERE pt.product_id = pv.product_id AND pt.store_id = v_store_id
     ORDER BY (pt.lang_code = 'az') DESC, pt.lang_code LIMIT 1),
    pv.sku,
    (SELECT vb.barcode FROM public.variant_barcodes vb
     WHERE vb.variant_id = pv.id AND vb.store_id = v_store_id
     ORDER BY vb.created_at LIMIT 1),
    pv.unit_of_measure,
    pv.on_hand,
    CASE
      WHEN lls.last_sale_date IS NOT NULL THEN
        GREATEST(0, EXTRACT(DAY FROM now() - lls.last_sale_date)::integer)
      ELSE
        GREATEST(0, EXTRACT(DAY FROM now() - fr.first_received)::integer)
    END AS days_since_last_sale,
    GREATEST(0, EXTRACT(DAY FROM now() - fr.first_received)::integer) AS days_since_first_receipt,
    COALESCE(vc.cost_price, vc.opening_cost, 0)::numeric(10,2) AS unit_cost,
    ROUND(pv.on_hand * COALESCE(vc.cost_price, vc.opening_cost, 0), 2)::numeric(12,2) AS capital_tied_up
  FROM public.product_variants pv
  JOIN public.products p ON p.id = pv.product_id AND p.store_id = v_store_id
  JOIN first_receipts fr ON fr.variant_id = pv.id
  LEFT JOIN trailing_sales ts ON ts.variant_id = pv.id
  LEFT JOIN lifetime_last_sale lls ON lls.variant_id = pv.id
  LEFT JOIN public.variant_costs vc ON vc.variant_id = pv.id AND vc.store_id = v_store_id
  WHERE pv.store_id = v_store_id
    AND pv.track_stock = true
    AND pv.on_hand > 0
    AND fr.first_received <= now() - (p_days || ' days')::interval
    AND COALESCE(ts.net_units, 0) <= 0
  ORDER BY capital_tied_up DESC, days_since_last_sale DESC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_margin_report(
  p_start_date  timestamp with time zone,
  p_end_date    timestamp with time zone,
  p_category_id uuid DEFAULT NULL::uuid
)
RETURNS TABLE(variant_id uuid, sku text, product_id uuid, product_title text, category_id uuid, category_name text, revenue numeric, cogs numeric, gross_margin numeric, margin_percent numeric, units_sold numeric, unpriced_units_out numeric)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_store_id uuid := public.current_store_id();
BEGIN
  RETURN QUERY
  WITH movement_sales AS (
    SELECT
      sm.id AS movement_id, sm.variant_id, sm.quantity_delta, sm.reason,
      sm.reference_type, sm.reference_id, sm.transaction_id,
      smc.total_cost AS cogs_total
    FROM public.stock_movements sm
    JOIN public.stock_movement_costs smc ON smc.movement_id = sm.id AND smc.store_id = v_store_id
    WHERE sm.store_id = v_store_id
      AND sm.posting_date >= p_start_date AND sm.posting_date < p_end_date
      AND sm.reason IN ('online_sale', 'counter_sale', 'customer_return')
  ),
  order_variant_unit_prices AS (
    SELECT oi.order_id, oi.variant_id,
           SUM(oi.line_total)::numeric / NULLIF(SUM(oi.quantity), 0) AS weighted_unit_price
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id AND o.store_id = v_store_id
    WHERE oi.store_id = v_store_id
      AND o.status NOT IN ('cancelled', 'refused_at_delivery')
    GROUP BY oi.order_id, oi.variant_id
  ),
  counter_line_prices AS (
    SELECT l.sale_id, l.variant_id, SUM(l.net_line_total) AS net_total, SUM(l.quantity) AS qty
    FROM public.counter_sale_lines l
    JOIN public.counter_sales cs ON cs.id = l.sale_id AND cs.store_id = v_store_id AND cs.status IN ('posted', 'voided')
    WHERE l.store_id = v_store_id
    GROUP BY l.sale_id, l.variant_id
  ),
  movement_revenue AS (
    SELECT
      ms.variant_id, ms.quantity_delta, ms.reason, ms.cogs_total,
      (ms.reference_type IN ('counter_sale', 'reservation')) AS is_signed,
      CASE
        WHEN ms.reference_type = 'order' THEN ovup.weighted_unit_price IS NOT NULL
        WHEN ms.reference_type = 'counter_sale' THEN clp.qty IS NOT NULL
        WHEN ms.reference_type = 'reservation' THEN r.id IS NOT NULL
        ELSE false
      END AS is_priced,
      CASE
        WHEN ms.reason IN ('online_sale', 'counter_sale') AND ms.reference_type = 'order' THEN
          COALESCE(ovup.weighted_unit_price * ABS(ms.quantity_delta), 0)
        WHEN ms.reason = 'customer_return' AND ms.reference_type = 'order' THEN
          -COALESCE(ovup.weighted_unit_price * ABS(ms.quantity_delta), 0)
        WHEN ms.reference_type = 'counter_sale' THEN
          COALESCE(ROUND(-ms.quantity_delta * clp.net_total / NULLIF(clp.qty, 0), 2), 0)
        WHEN ms.reference_type = 'reservation' THEN
          COALESCE(SIGN(-ms.quantity_delta) * r.agreed_price, 0)
        ELSE 0
      END AS revenue_amount
    FROM movement_sales ms
    LEFT JOIN order_variant_unit_prices ovup
      ON ovup.order_id = CASE WHEN ms.reference_type = 'order' THEN ms.reference_id::uuid END
     AND ovup.variant_id = ms.variant_id
    LEFT JOIN counter_line_prices clp
      ON ms.reference_type = 'counter_sale'
     AND clp.sale_id = ms.transaction_id
     AND clp.variant_id = ms.variant_id
    LEFT JOIN public.reservations r
      ON r.id = CASE WHEN ms.reference_type = 'reservation' THEN ms.reference_id::uuid END
     AND r.store_id = v_store_id
  ),
  non_tracked_lines AS (
    SELECT
      l.variant_id,
      l.quantity::numeric AS units,
      l.net_line_total::numeric AS revenue
    FROM public.counter_sale_lines l
    JOIN public.counter_sales cs ON cs.id = l.sale_id AND cs.store_id = v_store_id
    JOIN public.product_variants pv ON pv.id = l.variant_id AND pv.store_id = v_store_id
    WHERE l.store_id = v_store_id
      AND cs.status = 'posted'
      AND cs.posting_date >= p_start_date AND cs.posting_date < p_end_date
      AND pv.track_stock = false
      AND NOT EXISTS (
        SELECT 1 FROM public.stock_movements sm
        WHERE sm.store_id = v_store_id
          AND sm.transaction_id = cs.id
          AND sm.variant_id = l.variant_id
      )
    UNION ALL
    SELECT
      oi.variant_id,
      oi.quantity::numeric AS units,
      oi.line_total::numeric AS revenue
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id AND o.store_id = v_store_id
    JOIN public.product_variants pv ON pv.id = oi.variant_id AND pv.store_id = v_store_id
    WHERE oi.store_id = v_store_id
      AND o.status NOT IN ('cancelled', 'refused_at_delivery')
      AND o.created_at >= p_start_date AND o.created_at < p_end_date
      AND pv.track_stock = false
      AND NOT EXISTS (
        SELECT 1 FROM public.stock_movements sm
        WHERE sm.store_id = v_store_id
          AND sm.reference_type = 'order'
          AND sm.reference_id = o.id::text
          AND sm.variant_id = oi.variant_id
      )
    UNION ALL
    SELECT
      rl.variant_id,
      -rl.quantity::numeric AS units,
      -rl.refund_amount::numeric AS revenue
    FROM public.customer_return_lines rl
    JOIN public.customer_returns cr ON cr.id = rl.return_id AND cr.store_id = v_store_id
    JOIN public.product_variants pv ON pv.id = rl.variant_id AND pv.store_id = v_store_id
    WHERE rl.store_id = v_store_id
      AND cr.status = 'posted'
      AND cr.posted_at >= p_start_date AND cr.posted_at < p_end_date
      AND pv.track_stock = false
      AND NOT EXISTS (
        SELECT 1 FROM public.stock_movements sm
        WHERE sm.store_id = v_store_id
          AND sm.reason = 'customer_return'
          AND sm.variant_id = rl.variant_id
          AND (sm.transaction_id = cr.id
               OR (sm.transaction_id = cr.sale_id AND sm.note = 'return:' || cr.return_number))
      )
  ),
  aggregated_metrics AS (
    SELECT
      combined.variant_id,
      SUM(combined.net_units_sold) AS net_units_sold,
      SUM(combined.total_cogs) AS total_cogs,
      SUM(combined.total_revenue) AS total_revenue,
      SUM(combined.unpriced_units_out) AS unpriced_units_out
    FROM (
      SELECT
        mr.variant_id,
        CASE WHEN mr.is_priced THEN -mr.quantity_delta ELSE 0 END AS net_units_sold,
        CASE
          WHEN NOT mr.is_priced THEN 0
          WHEN mr.is_signed THEN -SIGN(mr.quantity_delta) * mr.cogs_total
          WHEN mr.reason IN ('online_sale', 'counter_sale') THEN mr.cogs_total
          WHEN mr.reason = 'customer_return' THEN -mr.cogs_total
          ELSE 0
        END AS total_cogs,
        CASE WHEN mr.is_priced THEN mr.revenue_amount ELSE 0 END AS total_revenue,
        CASE
          WHEN NOT mr.is_priced AND mr.reason IN ('online_sale', 'counter_sale') THEN -mr.quantity_delta
          ELSE 0
        END AS unpriced_units_out
      FROM movement_revenue mr
      UNION ALL
      SELECT
        ntl.variant_id,
        ntl.units AS net_units_sold,
        0::numeric AS total_cogs,
        ntl.revenue AS total_revenue,
        0::numeric AS unpriced_units_out
      FROM non_tracked_lines ntl
    ) combined
    GROUP BY combined.variant_id
  )
  SELECT
    pv.id, pv.sku, p.id,
    (SELECT pt.title FROM public.product_translations pt
      WHERE pt.product_id = p.id AND pt.store_id = v_store_id
      ORDER BY (pt.lang_code = 'az') DESC, pt.lang_code LIMIT 1),
    pc.category_id,
    (SELECT ct.title FROM public.category_translations ct
      WHERE ct.category_id = pc.category_id AND ct.store_id = v_store_id
      ORDER BY (ct.lang_code = 'az') DESC, ct.lang_code LIMIT 1),
    COALESCE(am.total_revenue, 0),
    COALESCE(am.total_cogs, 0),
    COALESCE(am.total_revenue, 0) - COALESCE(am.total_cogs, 0),
    CASE WHEN COALESCE(am.total_revenue, 0) > 0
      THEN ROUND(((COALESCE(am.total_revenue, 0) - COALESCE(am.total_cogs, 0)) / am.total_revenue) * 100, 2)
      ELSE 0 END,
    COALESCE(am.net_units_sold, 0),
    COALESCE(am.unpriced_units_out, 0)
  FROM public.product_variants pv
  JOIN public.products p ON p.id = pv.product_id AND p.store_id = v_store_id
  LEFT JOIN LATERAL (
    SELECT x.category_id FROM public.product_categories x
    WHERE x.product_id = p.id AND x.store_id = v_store_id
      AND (p_category_id IS NULL OR x.category_id = p_category_id)
    ORDER BY x.category_id LIMIT 1
  ) pc ON true
  LEFT JOIN aggregated_metrics am ON am.variant_id = pv.id
  WHERE pv.store_id = v_store_id
    AND (p_category_id IS NULL OR pc.category_id IS NOT NULL)
    AND ((am.net_units_sold IS NOT NULL AND am.net_units_sold <> 0)
      OR (am.total_revenue IS NOT NULL AND am.total_revenue <> 0)
      OR (am.unpriced_units_out IS NOT NULL AND am.unpriced_units_out <> 0))
  ORDER BY 9 DESC;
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
