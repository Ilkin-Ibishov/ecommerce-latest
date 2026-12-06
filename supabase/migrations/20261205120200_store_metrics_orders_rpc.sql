-- SHL-005 & SHL-006: Aggregate store-metrics order count and goods revenue in Postgres,
-- excluding cancelled and refused_at_delivery orders from revenue_total while avoiding
-- PostgREST's 1000-row max_rows cap.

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
