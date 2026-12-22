-- Rollback of 20261223090600_order_views_schedule.sql. Plain SQL, not applied by any tool.
-- Roll the store pages back first: the order list selects closed_day. A view cannot lose a column by a replace, so
-- order_marks is dropped and made again with its grants. Restores 20261219160400 and 20261221150100.
CREATE OR REPLACE VIEW public.order_aged_holds WITH (security_invoker = true) AS
SELECT
  o.store_id,
  o.id,
  o.status,
  o.source,
  o.customer_name,
  o.customer_phone,
  o.total_azn,
  o.created_at,
  MIN(r.created_at) AS oldest_hold_at,
  SUM(r.quantity)::numeric(12,3) AS held_units,
  COUNT(r.id)::integer AS held_lines
FROM public.orders AS o
JOIN public.order_items AS oi ON oi.order_id = o.id AND oi.store_id = o.store_id
JOIN public.reservations AS r ON r.order_item_id = oi.id AND r.store_id = o.store_id
WHERE r.hold_type = 'order_hold'
  AND r.status = 'active'
  AND o.status IN ('pending'::public.order_status, 'phone_verified'::public.order_status,
                   'preparing'::public.order_status)
GROUP BY o.store_id, o.id, o.status, o.source, o.customer_name, o.customer_phone, o.total_azn, o.created_at;

DROP VIEW public.order_marks;
CREATE VIEW public.order_marks WITH (security_invoker = true) AS
SELECT o.store_id,
       o.id AS order_id,
       o.source,
       COALESCE(c.unanswered, 0)::integer AS unanswered_calls,
       c.last_call_at,
       (o.status = 'pending'::public.order_status AND COALESCE(c.unanswered, 0) >= 3) AS no_answer,
       COALESCE(t.paid, 0)::numeric(10,2) AS paid_by_transfer,
       GREATEST(o.total_azn - COALESCE(t.paid, 0), 0)::numeric(10,2) AS to_collect,
       (COALESCE(t.paid, 0) > o.total_azn) AS overpaid,
       CASE WHEN o.confirmed_total IS NOT NULL THEN o.total_azn END AS reconfirm_total,
       (o.confirmed_total IS NOT NULL) AS reconfirm,
       COALESCE(s.short_units, 0)::integer AS short_units
FROM public.orders AS o
LEFT JOIN LATERAL (
  SELECT count(*) FILTER (
           WHERE oc.outcome = 'no_answer'
             AND oc.created_at > COALESCE((SELECT max(a.created_at) FROM public.order_calls AS a
                                           WHERE a.order_id = o.id AND a.outcome = 'answered'), '-infinity'::timestamptz)
         ) AS unanswered,
         max(oc.created_at) AS last_call_at
  FROM public.order_calls AS oc WHERE oc.order_id = o.id
) AS c ON true
LEFT JOIN LATERAL (
  SELECT sum(ot.amount) AS paid FROM public.order_transfers AS ot
  WHERE ot.order_id = o.id AND ot.voided_at IS NULL
) AS t ON true
LEFT JOIN (
  SELECT q.order_id,
         sum(q.quantity - LEAST(q.quantity, GREATEST(q.on_hand - q.held_before, 0))) AS short_units
  FROM public.order_hold_queue AS q
  WHERE q.order_id IS NOT NULL
  GROUP BY q.order_id
) AS s ON s.order_id = o.id;
REVOKE ALL ON public.order_marks FROM anon, authenticated, store_api;
GRANT SELECT ON public.order_marks TO authenticated, store_api, service_role;
