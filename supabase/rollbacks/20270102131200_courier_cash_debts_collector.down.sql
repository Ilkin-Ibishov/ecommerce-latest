-- Rollback of 20270102131200_courier_cash_debts_collector.sql. Not applied by any tool.
-- Restores courier_cash_debts from 20261219175400_self_delivery_review.sql.
CREATE OR REPLACE FUNCTION public.courier_cash_debts(p_store_id uuid)
 RETURNS TABLE(courier_id uuid, full_name text, phone text, shortfall_total numeric, debt_paid_total numeric, written_off_total numeric, balance numeric, handovers_waiting integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT u.id, u.full_name, u.phone,
    COALESCE(h.shortfall, 0)::numeric(12,2),
    COALESCE(h.debt_paid, 0)::numeric(12,2),
    COALESCE(w.amount, 0)::numeric(12,2),
    (COALESCE(h.shortfall, 0) - COALESCE(h.debt_paid, 0) - COALESCE(w.amount, 0))::numeric(12,2),
    COALESCE(h.waiting, 0)::integer
  FROM public.users u
  LEFT JOIN LATERAL (
    SELECT sum(x.shortfall) AS shortfall, sum(x.debt_paid) AS debt_paid,
      count(*) FILTER (WHERE x.status = 'waiting_owner') AS waiting
    FROM public.courier_handovers x
    WHERE x.store_id = p_store_id AND x.courier_id = u.id AND x.status <> 'reopened'
  ) h ON true
  LEFT JOIN LATERAL (
    SELECT sum(d.amount) AS amount FROM public.courier_debt_writeoffs d
    WHERE d.store_id = p_store_id AND d.courier_id = u.id
  ) w ON true
  -- Only the caller's own store (the request's store): another store's id reads nothing.
  WHERE u.store_id = p_store_id AND p_store_id = public.default_store_id()
    -- #494 (Q-12): a seller who carried orders themselves is settled like a courier.
    AND (u.role = 'courier'
         OR (u.role = 'staff' AND EXISTS (SELECT 1 FROM public.orders AS o
                                          WHERE o.store_id = u.store_id AND o.carrier_user_id = u.id
                                            AND o.courier_id IS NULL)))
$function$;
