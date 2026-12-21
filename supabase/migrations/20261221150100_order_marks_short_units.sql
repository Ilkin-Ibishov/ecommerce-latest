-- #441: order_marks gains short_units, the units of an open order that on hand no longer covers when the oldest
-- order gets its units first (order_hold_queue, 20261221150000). The order list and the order page show it as a
-- badge and a notice, so staff see it before they confirm the order by phone and before courier assignment.
-- Every existing column keeps its name, type and position (source: 20261214180900_order_marks_view.sql); the new
-- column goes last. The functions that read order_marks use to_collect and paid_by_transfer only, and Postgres
-- drops the unused join for them. Empty database or existing rows: no row is written.
CREATE OR REPLACE VIEW public.order_marks WITH (security_invoker = true) AS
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
