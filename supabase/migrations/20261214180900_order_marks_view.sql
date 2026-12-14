-- S9 (rules §4, design note §2): the marks the order list and detail show, in one place.
-- unanswered_calls: calls without an answer since the last answered call (all of them when none was answered).
-- no_answer: a pending order with 3 or more of them. paid_by_transfer: the transfers that are not voided.
-- to_collect: what the courier collects (total less paid, not below 0); overpaid: paid above the total (an edit
-- lowered it; refunds are S11). reconfirm: the total waits for the customer's yes; reconfirm_total is that total.
-- security_invoker, so a reader sees only the orders, calls and transfers RLS lets them read.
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
       (o.confirmed_total IS NOT NULL) AS reconfirm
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
) AS t ON true;

REVOKE ALL ON public.order_marks FROM anon, authenticated, store_api;
GRANT SELECT ON public.order_marks TO authenticated, store_api, service_role;
