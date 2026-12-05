-- SHL-005 & SHL-006: Aggregate dashboard and store-metrics order KPIs in Postgres,
-- excluding cancelled and refused_at_delivery orders from revenue, AOV, daily chart,
-- top products, and revenue by category, while avoiding PostgREST's 1000-row cap.

CREATE OR REPLACE FUNCTION public.get_store_metrics_orders(
  p_from timestamptz,
  p_to   timestamptz
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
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
  WHERE o.created_at >= p_from
    AND o.created_at <= p_to;
$$;

REVOKE ALL ON FUNCTION public.get_store_metrics_orders(timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_store_metrics_orders(timestamptz, timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.get_dashboard_summary(
  p_from         timestamptz,
  p_to           timestamptz,
  p_compare_from timestamptz,
  p_compare_to   timestamptz
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH current_orders AS (
    SELECT
      COALESCE(
        SUM(o.subtotal_azn - COALESCE(o.discount_azn, 0))
          FILTER (WHERE o.status NOT IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status)),
        0
      )::numeric(14, 2) AS revenue,
      COUNT(*)::bigint AS order_count,
      COUNT(*) FILTER (
        WHERE o.status NOT IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status)
      )::bigint AS revenue_order_count,
      COUNT(*) FILTER (WHERE o.status = 'pending'::public.order_status)::bigint AS pending_count,
      COUNT(*) FILTER (WHERE o.status = 'cancelled'::public.order_status)::bigint AS cancelled_count
    FROM public.orders o
    WHERE o.created_at >= p_from
      AND o.created_at <= p_to
  ),
  previous_orders AS (
    SELECT
      COALESCE(
        SUM(o.subtotal_azn - COALESCE(o.discount_azn, 0))
          FILTER (WHERE o.status NOT IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status)),
        0
      )::numeric(14, 2) AS revenue,
      COUNT(*)::bigint AS order_count,
      COUNT(*) FILTER (
        WHERE o.status NOT IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status)
      )::bigint AS revenue_order_count,
      COUNT(*) FILTER (WHERE o.status = 'pending'::public.order_status)::bigint AS pending_count,
      COUNT(*) FILTER (WHERE o.status = 'cancelled'::public.order_status)::bigint AS cancelled_count
    FROM public.orders o
    WHERE o.created_at >= p_compare_from
      AND o.created_at <= p_compare_to
  ),
  current_customers AS (
    SELECT COUNT(*)::bigint AS cnt
    FROM public.users u
    WHERE u.created_at >= p_from
      AND u.created_at <= p_to
  ),
  previous_customers AS (
    SELECT COUNT(*)::bigint AS cnt
    FROM public.users u
    WHERE u.created_at >= p_compare_from
      AND u.created_at <= p_compare_to
  ),
  current_coupons AS (
    SELECT COUNT(*)::bigint AS cnt
    FROM public.coupon_usages cu
    WHERE cu.created_at >= p_from
      AND cu.created_at <= p_to
  ),
  daily_rev AS (
    SELECT
      to_char((o.created_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS day,
      COALESCE(SUM(o.subtotal_azn - COALESCE(o.discount_azn, 0)), 0)::numeric(14, 2) AS revenue
    FROM public.orders o
    WHERE o.created_at >= p_from
      AND o.created_at <= p_to
      AND o.status NOT IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status)
    GROUP BY 1
    ORDER BY 1
  ),
  status_counts AS (
    SELECT
      o.status::text AS status,
      COUNT(*)::bigint AS count
    FROM public.orders o
    GROUP BY o.status
    ORDER BY COUNT(*) DESC, o.status::text ASC
  ),
  revenue_items AS (
    SELECT
      oi.product_id,
      oi.product_title_snapshot,
      oi.quantity,
      oi.line_total
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    WHERE o.created_at >= p_from
      AND o.created_at <= p_to
      AND o.status NOT IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status)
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
    SELECT
      tp.item_key AS product_id,
      tp.title,
      tp.units,
      tp.revenue,
      img.url AS image
    FROM top_prod_agg tp
    LEFT JOIN LATERAL (
      SELECT pi.url
      FROM public.product_images pi
      WHERE pi.product_id = tp.product_id
      ORDER BY pi.sort_order ASC, pi.id ASC
      LIMIT 1
    ) img ON tp.product_id IS NOT NULL
    ORDER BY tp.revenue DESC, tp.item_key ASC
  ),
  cat_rev AS (
    SELECT
      pcat.category_id,
      COALESCE(ct.title, 'Other') AS title,
      SUM(ri.line_total)::numeric(14, 2) AS revenue
    FROM revenue_items ri
    JOIN LATERAL (
      SELECT pc.category_id
      FROM public.product_categories pc
      WHERE pc.product_id = ri.product_id
      ORDER BY pc.category_id ASC
      LIMIT 1
    ) pcat ON ri.product_id IS NOT NULL
    LEFT JOIN LATERAL (
      SELECT c.title
      FROM public.category_translations c
      WHERE c.category_id = pcat.category_id
      ORDER BY (c.lang_code = 'az') DESC, c.lang_code ASC
      LIMIT 1
    ) ct ON true
    GROUP BY pcat.category_id, COALESCE(ct.title, 'Other')
    ORDER BY SUM(ri.line_total) DESC, pcat.category_id ASC
    LIMIT 8
  ),
  recent_ord AS (
    SELECT
      o.id,
      o.status::text AS status,
      o.total_azn,
      o.customer_name,
      o.customer_phone,
      o.created_at
    FROM public.orders o
    ORDER BY o.created_at DESC, o.id DESC
    LIMIT 10
  ),
  low_stock AS (
    SELECT
      p.id,
      p.stock,
      COALESCE(pt.title, 'Unknown') AS title,
      img.url AS image
    FROM public.products p
    LEFT JOIN LATERAL (
      SELECT t.title
      FROM public.product_translations t
      WHERE t.product_id = p.id
      ORDER BY (t.lang_code = 'az') DESC, t.lang_code ASC
      LIMIT 1
    ) pt ON true
    LEFT JOIN LATERAL (
      SELECT pi.url
      FROM public.product_images pi
      WHERE pi.product_id = p.id
      ORDER BY pi.sort_order ASC, pi.id ASC
      LIMIT 1
    ) img ON true
    WHERE p.stock < 10
    ORDER BY p.stock ASC, p.id ASC
    LIMIT 10
  )
  SELECT jsonb_build_object(
    'current', jsonb_build_object(
      'revenue', (SELECT revenue FROM current_orders),
      'order_count', (SELECT order_count FROM current_orders),
      'revenue_order_count', (SELECT revenue_order_count FROM current_orders),
      'pending_count', (SELECT pending_count FROM current_orders),
      'cancelled_count', (SELECT cancelled_count FROM current_orders),
      'new_customers', (SELECT cnt FROM current_customers),
      'coupon_usages', (SELECT cnt FROM current_coupons)
    ),
    'previous', jsonb_build_object(
      'revenue', (SELECT revenue FROM previous_orders),
      'order_count', (SELECT order_count FROM previous_orders),
      'revenue_order_count', (SELECT revenue_order_count FROM previous_orders),
      'pending_count', (SELECT pending_count FROM previous_orders),
      'cancelled_count', (SELECT cancelled_count FROM previous_orders),
      'new_customers', (SELECT cnt FROM previous_customers)
    ),
    'daily_revenue', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object('date', d.day, 'revenue', d.revenue) ORDER BY d.day) FROM daily_rev d),
      '[]'::jsonb
    ),
    'status_breakdown', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object('status', s.status, 'count', s.count) ORDER BY s.count DESC, s.status ASC) FROM status_counts s),
      '[]'::jsonb
    ),
    'top_products', COALESCE(
      (SELECT jsonb_agg(
        jsonb_build_object(
          'product_id', tp.product_id,
          'title', tp.title,
          'units', tp.units,
          'revenue', tp.revenue,
          'image', tp.image
        )
        ORDER BY tp.revenue DESC, tp.product_id ASC
      ) FROM top_prod_with_img tp),
      '[]'::jsonb
    ),
    'revenue_by_category', COALESCE(
      (SELECT jsonb_agg(
        jsonb_build_object(
          'category_id', cr.category_id,
          'title', cr.title,
          'revenue', cr.revenue
        )
        ORDER BY cr.revenue DESC, cr.category_id ASC
      ) FROM cat_rev cr),
      '[]'::jsonb
    ),
    'recent_orders', COALESCE(
      (SELECT jsonb_agg(
        jsonb_build_object(
          'id', r.id,
          'status', r.status,
          'total_azn', r.total_azn,
          'customer_name', r.customer_name,
          'customer_phone', r.customer_phone,
          'created_at', r.created_at
        )
        ORDER BY r.created_at DESC, r.id DESC
      ) FROM recent_ord r),
      '[]'::jsonb
    ),
    'low_stock_products', COALESCE(
      (SELECT jsonb_agg(
        jsonb_build_object(
          'id', ls.id,
          'stock', ls.stock,
          'title', ls.title,
          'image', ls.image
        )
        ORDER BY ls.stock ASC, ls.id ASC
      ) FROM low_stock ls),
      '[]'::jsonb
    )
  );
$$;

REVOKE ALL ON FUNCTION public.get_dashboard_summary(timestamptz, timestamptz, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_dashboard_summary(timestamptz, timestamptz, timestamptz, timestamptz) TO service_role;
