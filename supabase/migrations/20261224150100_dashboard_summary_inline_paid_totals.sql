-- #687 (SATIO-API-5): inline order_item_paid_totals inside get_dashboard_summary as a set-based window
-- calculation. order_item_paid_totals has SET search_path TO '', so Postgres cannot inline it and ran a
-- separate function execution per order in CROSS JOIN LATERAL, hitting the 8s statement_timeout even when
-- discount_azn = 0. Only revenue_items changes; the body otherwise matches 20261219100000, keeping
-- SECURITY DEFINER, SET search_path = public, owner store_api (20261207250100), and exact grants.
-- No rows change, so an empty and a filled database behave the same.
-- Rollback: supabase/rollbacks/20261224150100_dashboard_summary_inline_paid_totals.down.sql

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
  WITH current_orders AS (
    SELECT
      COALESCE(SUM(o.subtotal_azn - COALESCE(o.discount_azn, 0))
        FILTER (WHERE o.status NOT IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status)), 0)::numeric(14, 2) AS revenue,
      COUNT(*)::bigint AS order_count,
      COUNT(*) FILTER (WHERE o.status NOT IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status))::bigint AS revenue_order_count,
      COUNT(*) FILTER (WHERE o.status = 'pending'::public.order_status)::bigint AS pending_count,
      COUNT(*) FILTER (WHERE o.status = 'cancelled'::public.order_status)::bigint AS cancelled_count
    FROM public.orders o
    WHERE o.created_at >= p_from AND o.created_at <= p_to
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
    WHERE o.created_at >= p_compare_from AND o.created_at <= p_compare_to
  ),
  current_customers AS (
    SELECT COUNT(*)::bigint AS cnt FROM public.users u WHERE u.created_at >= p_from AND u.created_at <= p_to
  ),
  previous_customers AS (
    SELECT COUNT(*)::bigint AS cnt FROM public.users u WHERE u.created_at >= p_compare_from AND u.created_at <= p_compare_to
  ),
  current_coupons AS (
    SELECT COUNT(*)::bigint AS cnt FROM public.coupon_usages cu WHERE cu.created_at >= p_from AND cu.created_at <= p_to
  ),
  daily_rev AS (
    SELECT
      to_char((o.created_at AT TIME ZONE COALESCE(NULLIF(p_tz, ''), 'Asia/Baku'))::date, 'YYYY-MM-DD') AS day,
      COALESCE(SUM(o.subtotal_azn - COALESCE(o.discount_azn, 0)), 0)::numeric(14, 2) AS revenue
    FROM public.orders o
    WHERE o.created_at >= p_from AND o.created_at <= p_to
      AND o.status NOT IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status)
    GROUP BY 1
    ORDER BY 1
  ),
  status_counts AS (
    SELECT o.status::text AS status, COUNT(*)::bigint AS count
    FROM public.orders o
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
    JOIN public.order_items oi ON oi.order_id = o.id
    LEFT JOIN public.product_variants pv
      ON COALESCE(o.discount_azn, 0) > 0 AND oi.product_id IS NULL AND pv.id = oi.variant_id
    LEFT JOIN public.products p
      ON COALESCE(o.discount_azn, 0) > 0 AND p.id = COALESCE(oi.product_id, pv.product_id)
    WHERE o.created_at >= p_from AND o.created_at <= p_to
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
    LEFT JOIN LATERAL (
      SELECT pi.url FROM public.product_images pi
      WHERE pi.product_id = tp.product_id
      ORDER BY pi.sort_order ASC, pi.id ASC
      LIMIT 1
    ) img ON tp.product_id IS NOT NULL
    ORDER BY tp.revenue DESC, tp.item_key ASC
  ),
  cat_rev AS (
    SELECT pcat.category_id, COALESCE(ct.title, 'Other') AS title, SUM(ri.line_total)::numeric(14, 2) AS revenue
    FROM revenue_items ri
    JOIN LATERAL (
      SELECT pc.category_id FROM public.product_categories pc
      WHERE pc.product_id = ri.product_id
      ORDER BY pc.category_id ASC
      LIMIT 1
    ) pcat ON ri.product_id IS NOT NULL
    LEFT JOIN LATERAL (
      SELECT c.title FROM public.category_translations c
      WHERE c.category_id = pcat.category_id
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
    ORDER BY o.created_at DESC, o.id DESC
    LIMIT 10
  ),
  low_stock AS (
    SELECT p.id, p.stock, COALESCE(pt.title, 'Unknown') AS title, img.url AS image
    FROM public.products p
    LEFT JOIN LATERAL (
      SELECT t.title FROM public.product_translations t
      WHERE t.product_id = p.id
      ORDER BY (t.lang_code = 'az') DESC, t.lang_code ASC
      LIMIT 1
    ) pt ON true
    LEFT JOIN LATERAL (
      SELECT pi.url FROM public.product_images pi
      WHERE pi.product_id = p.id
      ORDER BY pi.sort_order ASC, pi.id ASC
      LIMIT 1
    ) img ON true
    WHERE p.stock < 10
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

ALTER FUNCTION public.get_dashboard_summary(timestamptz, timestamptz, timestamptz, timestamptz, text) OWNER TO store_api;
REVOKE ALL ON FUNCTION public.get_dashboard_summary(timestamptz, timestamptz, timestamptz, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_dashboard_summary(timestamptz, timestamptz, timestamptz, timestamptz, text) TO service_role, store_api;
