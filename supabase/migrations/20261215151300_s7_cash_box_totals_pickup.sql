-- S7 follow-up (#346): cash_box_totals (20261215150600) replaced with the same signature and grants; new key
-- 'pickup_cash': cash paid at the shop for pickup orders (pickup_payments). Older closes' stored totals lack the
-- key, which counts as 0 (design note §7). Function only: no data changes.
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
    'deposit_refund', (SELECT -COALESCE(sum(mv.amount), 0) FROM mv WHERE mv.kind = 'deposit_refund')
  )
$function$;
REVOKE ALL ON FUNCTION public.cash_box_totals(uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;
