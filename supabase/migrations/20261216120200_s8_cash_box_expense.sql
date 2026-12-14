-- S8 money page (rules §6: `expense` is in the fixed list of non-sale cash movements; spec AC 2): an expense paid in
-- cash lowers expected cash from the moment it is recorded, and its reversal puts the amount back. Replaces
-- cash_box_totals from 20261216110600_s11_cash_box_return_refunds.sql (the latest), keeping its signature, settings
-- and grants, and adds only the `expense` key (signed, money out is negative). Older snapshots in cash_closes.totals have no
-- `expense` key and count it as 0, and expenses start empty, so no period changes: the same on an empty database
-- and on one with rows.
CREATE OR REPLACE FUNCTION public.cash_box_totals(p_store_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  WITH mv AS (
    -- A reversal counts against the kind of the movement it undoes.
    SELECT COALESCE(o.kind, m.kind) AS kind, CASE WHEN m.kind = 'reversal' THEN -m.amount ELSE m.amount END AS amount
    FROM public.cash_movements m
    LEFT JOIN public.cash_movements o ON o.id = m.reverses_id
    WHERE m.store_id = p_store_id
  )
  SELECT jsonb_build_object(
    'sales_cash', (SELECT COALESCE(sum(p.amount), 0) FROM public.counter_sale_payments p
                   JOIN public.counter_sales s ON s.id = p.sale_id
                   WHERE p.store_id = p_store_id AND p.method = 'cash' AND s.status = 'posted'),
    'debt_repaid_cash', (SELECT COALESCE(sum(CASE WHEN e.kind = 'reversal' THEN -e.amount ELSE e.amount END), 0)
                         FROM public.counter_debt_entries e
                         LEFT JOIN public.counter_debt_entries o ON o.id = e.reverses_entry_id
                         WHERE e.store_id = p_store_id AND COALESCE(o.kind, e.kind) = 'repayment'
                           AND COALESCE(o.method, e.method) = 'cash'),
    'deposits_cash', (SELECT COALESCE(sum(r.amount), 0) FROM public.reservation_payments r
                      WHERE r.store_id = p_store_id AND r.method = 'cash'),
    'courier_cash', (SELECT COALESCE(sum(h.cash_amount), 0) FROM public.courier_handovers h
                     WHERE h.store_id = p_store_id AND h.status <> 'reopened'),
    'pickup_cash', (SELECT COALESCE(sum(p.amount), 0) FROM public.pickup_payments p
                    WHERE p.store_id = p_store_id AND p.method = 'cash'),
    'top_up', (SELECT COALESCE(sum(mv.amount), 0) FROM mv WHERE mv.kind = 'top_up'),
    'owner_take_out', (SELECT -COALESCE(sum(mv.amount), 0) FROM mv WHERE mv.kind = 'owner_take_out'),
    'deposit_refund', (SELECT -COALESCE(sum(mv.amount), 0) FROM mv WHERE mv.kind = 'deposit_refund'),
    'return_refund_cash', (SELECT -COALESCE(sum(rf.amount), 0) FROM public.customer_return_refunds rf
                           JOIN public.customer_returns r ON r.id = rf.return_id
                           WHERE rf.store_id = p_store_id AND rf.method = 'cash' AND r.status = 'posted'),
    -- S8: cash expenses less their reversals (a reversal row has no paid_from; it follows the expense it undoes).
    'expense', (SELECT -COALESCE(sum(CASE WHEN x.kind = 'reversal' THEN -x.amount ELSE x.amount END), 0)
                FROM public.expenses x
                LEFT JOIN public.expenses o ON o.id = x.reverses_id
                WHERE x.store_id = p_store_id AND COALESCE(o.paid_from, x.paid_from) = 'cash')
  )
$function$;
REVOKE ALL ON FUNCTION public.cash_box_totals(uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;
