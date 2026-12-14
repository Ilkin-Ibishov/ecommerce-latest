-- S6 till payments (docs/design-notes/s6-till-payments.md §4): the sale result also gives the till customer, the
-- reasons a seller's sale waits for the owner (approval_reasons) and the payment legs, so the till and the receipt
-- show them. Source: 20261130061537_remote_schema.sql; search_path as pinned by 20261206160000, grants unchanged.
-- Function only: the same on an empty database and on one with rows.

CREATE OR REPLACE FUNCTION public.counter_sale_json(p_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'id', cs.id,
    'sale_number', cs.sale_number,
    'status', cs.status,
    'needs_owner_reason', cs.needs_owner_reason,
    'approval_reasons', to_jsonb(COALESCE(cs.approval_reasons, ARRAY[]::text[])),
    'customer_id', cs.customer_id,
    'total_amount', cs.total_amount,
    'total_mismatch', cs.total_mismatch,
    'payments', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('method', p.method, 'amount', p.amount) ORDER BY p.method)
      FROM public.counter_sale_payments p WHERE p.sale_id = cs.id), '[]'::jsonb),
    'lines', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'line_no', l.line_no,
        'price_mismatch', l.price_mismatch,
        'reservation_override', l.reservation_override,
        'posted_after_count', l.posted_after_count) ORDER BY l.line_no)
      FROM public.counter_sale_lines l WHERE l.sale_id = cs.id), '[]'::jsonb))
  FROM public.counter_sales cs WHERE cs.id = p_id;
$function$;
