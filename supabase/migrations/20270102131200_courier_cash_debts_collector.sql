-- #959 (docs/design-notes/earn-02.md): unhanded cash stays with the carrier at delivery.
-- courier_cash_debts: latest body from 20261219175400. A seller stays on the list while they
-- collected cash that is still unhanded, or while a hand-over of theirs is still open, even
-- after change_order_carrier moves carrier_user_id. Signature, stability and grants stay.
-- Applies to an empty database and to one with rows: function only.
-- Rollback: supabase/rollbacks/20270102131200_courier_cash_debts_collector.down.sql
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
                                            AND o.courier_id IS NULL))
         OR EXISTS (SELECT 1 FROM public.courier_handovers AS x
                    WHERE x.store_id = u.store_id AND x.courier_id = u.id AND x.status <> 'reopened')
         OR EXISTS (
           SELECT 1 FROM public.orders AS o
           WHERE o.store_id = u.store_id
             AND o.status = 'delivered'::public.order_status
             AND COALESCE(o.delivery_kind, 'own_courier') = 'own_courier'
             AND NOT o.is_pickup
             AND NOT EXISTS (SELECT 1 FROM public.pickup_payments pp
                             WHERE pp.store_id = o.store_id AND pp.order_id = o.id)
             AND NOT EXISTS (SELECT 1 FROM public.courier_handover_orders ho
                             WHERE ho.order_id = o.id AND ho.active)
             AND (SELECT c.old_user_id FROM public.sale_attribution_changes c
                  WHERE c.store_id = o.store_id AND c.entity_type = 'order'
                    AND c.entity_id = o.id AND c.field = 'carrier'
                  ORDER BY c.changed_at, c.id LIMIT 1) = u.id
         ))
$function$;
