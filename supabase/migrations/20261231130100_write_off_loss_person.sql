-- #818 (follow-up of #807, docs/rules/05-counter.md §5): in the loss report, the line a return of a written-off debt
-- sale takes off the debt write-off loss sits on the row of whoever wrote that debt off, not on whoever posted the
-- return. Debt is pooled per customer, so it is the customer's newest write-off still standing when the return's
-- refund row was written; reverse_counter_debt_entry refuses (ST092) to reverse a write-off once a return of the
-- customer's debt sales posted after it, so the pick does not move later. With no such write-off (none found), the
-- line stays on whoever posted the return, as before. Only the line's person changes: amounts and days stay.
-- Limit: when two people wrote off debt for one customer, the newest of them gets the line even if oldest-first
-- matching used the other's write-off for this sale. Only the person differs, never a total; only the owner writes debt
-- off today (§5).
-- Source: 20261228150000_write_off_return.sql (its latest definition). money_summary has no person and is unchanged.
-- Signature, SECURITY DEFINER, search_path, owner and grants unchanged. The same on an empty database and on one with
-- rows.
-- Rollback: supabase/rollbacks/20261231130100_write_off_loss_person.down.sql

CREATE OR REPLACE FUNCTION public.get_loss_report(p_from date, p_to date)
RETURNS TABLE(actor_id uuid, kind text, reason text, units numeric, value numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH bounds AS (
    SELECT (p_from::timestamp AT TIME ZONE 'Asia/Baku') AS t0,
           ((p_to + 1)::timestamp AT TIME ZONE 'Asia/Baku') AS t1,
           public.current_store_id() AS store_id
  ), moves AS (
    SELECT sm.actor_id,
      CASE
        WHEN sm.reason = 'damage_write_off' THEN 'write_off'
        WHEN sm.reference_type = 'counter_sale' THEN 'till_correction'
        WHEN sm.quantity_delta < 0 THEN 'stocktake_down'
        ELSE 'stocktake_up'
      END AS kind,
      CASE WHEN sm.reason = 'damage_write_off' THEN
        CASE WHEN btrim(split_part(COALESCE(sm.note, ''), ':', 1))
                  IN ('damaged', 'faulty', 'lost', 'expired', 'sample_gift', 'personal_use', 'decor')
             THEN btrim(split_part(sm.note, ':', 1)) ELSE 'other' END
      END AS reason,
      abs(sm.quantity_delta) AS units,
      COALESCE(smc.total_cost, 0) AS value
    FROM public.stock_movements sm
    CROSS JOIN bounds b
    LEFT JOIN public.stock_movement_costs smc ON smc.movement_id = sm.id AND smc.store_id = b.store_id
    WHERE sm.store_id = b.store_id
      AND sm.posting_date >= b.t0 AND sm.posting_date < b.t1
      AND (sm.reason = 'damage_write_off'
           OR (sm.reason = 'stocktake_correction' AND sm.reference_type IN ('counter_sale', 'stocktake')))
  ), voids AS (
    SELECT cs.cashier_id AS actor_id, 'void'::text AS kind, NULL::text AS reason,
      (SELECT COALESCE(sum(csl.quantity), 0)
       FROM public.counter_sale_lines csl
       WHERE csl.sale_id = cs.id AND csl.store_id = b.store_id)::numeric AS units,
      cs.total_amount AS value
    FROM public.counter_sales cs
    CROSS JOIN bounds b
    WHERE cs.store_id = b.store_id
      AND cs.status = 'voided' AND cs.voided_at >= b.t0 AND cs.voided_at < b.t1
  ), courier AS (
    SELECT NULL::uuid AS actor_id,
      CASE WHEN e.kind = 'waived' THEN 'courier_waived' ELSE 'courier_not_returned' END AS kind,
      NULL::text AS reason,
      COALESCE(e.quantity, 0)::numeric AS units,
      e.amount AS value
    FROM public.order_courier_events e
    CROSS JOIN bounds b
    WHERE e.store_id = b.store_id
      AND e.kind IN ('not_returned', 'waived') AND e.created_at >= b.t0 AND e.created_at < b.t1
  ), debts AS (
    -- #782 (§5): a customer's debt the owner wrote off, on the owner's row; a reversed write-off is not a loss.
    SELECT e.actor_id, 'debt_write_off'::text AS kind, NULL::text AS reason, 0::numeric AS units, e.amount AS value
    FROM public.counter_debt_entries e
    CROSS JOIN bounds b
    WHERE e.store_id = b.store_id
      AND e.kind = 'write_off' AND e.created_at >= b.t0 AND e.created_at < b.t1
      AND NOT EXISTS (SELECT 1 FROM public.counter_debt_entries r
                      WHERE r.store_id = b.store_id AND r.reverses_entry_id = e.id)
    UNION ALL
    -- #807 (§5): goods back on a return of a written-off debt sale take that part off the loss, on the return's day.
    -- #818: on the row of whoever wrote the debt off (the customer's newest write-off still standing when the refund
    -- row was written; a write-off cannot be reversed once such a return posted after it, so this stays put), and on
    -- whoever posted the return only when none is found.
    SELECT COALESCE(
             (SELECT w.actor_id FROM public.counter_debt_entries w
              WHERE w.store_id = b.store_id AND w.customer_id = cs.customer_id AND w.kind = 'write_off'
                AND w.created_at <= rf.created_at
                AND NOT EXISTS (SELECT 1 FROM public.counter_debt_entries r
                                WHERE r.store_id = b.store_id AND r.reverses_entry_id = w.id)
              ORDER BY w.created_at DESC, w.id DESC
              LIMIT 1),
             cr.resolved_by, cr.created_by),
      'debt_write_off'::text, NULL::text, 0::numeric, -rf.amount
    FROM public.customer_return_refunds rf
    JOIN public.customer_returns cr ON cr.id = rf.return_id
    JOIN public.counter_sales cs ON cs.id = cr.sale_id
    CROSS JOIN bounds b
    WHERE rf.store_id = b.store_id AND rf.method = 'write_off' AND cr.status = 'posted'
      AND cr.posted_at >= b.t0 AND cr.posted_at < b.t1
  ), all_rows AS (
    SELECT m.actor_id, m.kind, m.reason, m.units, m.value FROM moves m
    UNION ALL SELECT v.actor_id, v.kind, v.reason, v.units, v.value FROM voids v
    UNION ALL SELECT c.actor_id, c.kind, c.reason, c.units, c.value FROM courier c
    UNION ALL SELECT d.actor_id, d.kind, d.reason, d.units, d.value FROM debts d
  )
  SELECT a.actor_id, a.kind, a.reason, sum(a.units), sum(a.value)
  FROM all_rows a
  GROUP BY a.actor_id, a.kind, a.reason
  ORDER BY a.actor_id NULLS LAST, a.kind, a.reason NULLS FIRST;
$function$;
