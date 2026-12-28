-- #782 (docs/rules/05-counter.md §5): "only the owner can write a debt off, with a reason; the write-off shows as a loss
-- in reports and the sale stays as it was". Before, a write-off lowered the customer's debt but no report showed it.
-- 1. get_loss_report adds a debt_write_off row (on the owner's row, units 0, value the amount written off).
--    Source: 20261227010100_report_rpcs_explicit_store_filter.sql.
-- 2. money_summary adds debt_written_off and takes it off net profit; revenue, cost of goods and gross profit unchanged.
--    Source: 20261221110000_rbac_money_functions.sql.
-- A write-off later reversed (a 'reversal' entry pointing at it) counts in neither. Signatures, SECURITY DEFINER,
-- search_path, owners and grants unchanged. Functions only: the same on an empty database and on one with rows.
-- Rollback: supabase/rollbacks/20261228130000_debt_write_off_loss.down.sql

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

CREATE OR REPLACE FUNCTION public.money_summary(p_from date, p_to date, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_rate numeric;
  v_till jsonb;
  v_online jsonb;
  v_returns jsonb;
  v_refunds jsonb;
  v_expenses jsonb;
  v_exp_total numeric;
  v_debt_wo numeric;
  v_comm_actual numeric;
  v_comm_est numeric;
  v_in jsonb;
  v_days jsonb;
  v_revenue numeric;
  v_cogs numeric;
  v_gross numeric;
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['money.view']);
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to OR p_to - p_from > 365 THEN
    RAISE EXCEPTION 'Pick a period of 1 to 366 days, from before to' USING ERRCODE = 'ST178';
  END IF;
  SELECT s.commission_pct INTO v_rate FROM public.bank_settings s WHERE s.store_id = v_store;
  v_rate := COALESCE(v_rate, 0);

  -- Till: posted sales sold in the period.
  WITH s AS (
    SELECT cs.id, cs.total_amount FROM public.counter_sales cs
    WHERE cs.store_id = v_store AND cs.status = 'posted'
      AND public.money_day(cs.sold_at) BETWEEN p_from AND p_to
  ), l AS (
    SELECT l.quantity, c.unit_cost FROM s
    JOIN public.counter_sale_lines l ON l.sale_id = s.id
    LEFT JOIN public.counter_sale_line_costs c ON c.sale_id = l.sale_id AND c.line_no = l.line_no
  )
  SELECT jsonb_build_object(
    'sales', (SELECT count(*) FROM s),
    'revenue', (SELECT COALESCE(sum(s.total_amount), 0) FROM s),
    'cogs', (SELECT COALESCE(round(sum(l.quantity * l.unit_cost), 2), 0) FROM l),
    'lines_without_cost', (SELECT count(*) FROM l WHERE l.unit_cost IS NULL))
  INTO v_till;

  -- Online: orders delivered in the period, less what the courier brought back.
  WITH o AS (
    SELECT o.id, o.subtotal_azn, o.discount_azn, COALESCE(o.delivery_fee_azn, 0) AS fee FROM public.orders o
    WHERE o.store_id = v_store AND o.status = 'delivered'::public.order_status
      AND public.money_day(public.order_delivered_at(o.id)) BETWEEN p_from AND p_to
  ), i AS (
    SELECT i.order_id, i.line_total, i.quantity,
      COALESCE((SELECT sum(e.quantity) FROM public.order_courier_events e
                WHERE e.item_id = i.id AND e.kind = 'out'), 0) AS out_qty,
      c.unit_cost
    FROM o JOIN public.order_items i ON i.order_id = o.id
    LEFT JOIN public.order_item_costs c ON c.item_id = i.id
  )
  SELECT jsonb_build_object(
    'orders', (SELECT count(*) FROM o),
    'goods', (SELECT COALESCE(sum(o.subtotal_azn - o.discount_azn), 0) FROM o)
      - (SELECT COALESCE(sum(round(i.line_total * LEAST(i.out_qty, i.quantity) / NULLIF(i.quantity, 0), 2)), 0) FROM i),
    'delivery_fees', (SELECT COALESCE(sum(o.fee), 0) FROM o),
    'cogs', (SELECT COALESCE(round(sum(GREATEST(i.quantity - i.out_qty, 0) * i.unit_cost), 2), 0) FROM i),
    'lines_without_cost', (SELECT count(*) FROM i WHERE i.unit_cost IS NULL AND i.quantity > i.out_qty))
  INTO v_online;

  -- Returns posted in the period (S11): refunded goods and delivery fees leave revenue; a unit back on the shelf
  -- (change of mind) takes its kept cost out of cost of goods, a faulty or damaged one stays a cost (written off).
  WITH r AS (
    SELECT cr.id, cr.sale_id, cr.fee_refund FROM public.customer_returns cr
    WHERE cr.store_id = v_store AND cr.status = 'posted' AND public.money_day(cr.posted_at) BETWEEN p_from AND p_to
  ), rl AS (
    SELECT l.quantity, l.refund_amount, l.reason, COALESCE(sc.unit_cost, oc.unit_cost) AS unit_cost
    FROM r JOIN public.customer_return_lines l ON l.return_id = r.id
    LEFT JOIN public.counter_sale_line_costs sc ON sc.sale_id = r.sale_id AND sc.line_no = l.line_no
    LEFT JOIN public.order_item_costs oc ON oc.item_id = l.order_item_id
  )
  SELECT jsonb_build_object(
    'returns', (SELECT count(*) FROM r),
    'goods', (SELECT COALESCE(sum(rl.refund_amount), 0) FROM rl),
    'delivery_fees', (SELECT COALESCE(sum(r.fee_refund), 0) FROM r),
    'cogs_back', (SELECT COALESCE(round(sum(rl.quantity * rl.unit_cost), 2), 0) FROM rl
                  WHERE rl.reason = 'change_of_mind'))
  INTO v_returns;
  -- Money given back on those returns, by how it was given (debt = taken off the customer's debt).
  SELECT COALESCE(jsonb_object_agg(x.method, x.total), '{}'::jsonb) INTO v_refunds
  FROM (SELECT rf.method, sum(rf.amount) AS total FROM public.customer_return_refunds rf
        JOIN public.customer_returns cr ON cr.id = rf.return_id
        WHERE rf.store_id = v_store AND cr.status = 'posted' AND public.money_day(cr.posted_at) BETWEEN p_from AND p_to
        GROUP BY rf.method) x;

  SELECT COALESCE(jsonb_object_agg(t.category, t.total), '{}'::jsonb), COALESCE(sum(t.total), 0)
  INTO v_expenses, v_exp_total
  FROM (
    SELECT x.category, sum(x.amount) AS total FROM public.expenses x
    WHERE x.store_id = v_store AND x.kind = 'expense' AND x.spent_on BETWEEN p_from AND p_to
      AND NOT EXISTS (SELECT 1 FROM public.expenses r WHERE r.reverses_id = x.id)
    GROUP BY x.category
  ) t;

  -- #782 (§5): a debt the owner wrote off is a loss of its day; the sale stays as it was, so revenue does not change.
  SELECT COALESCE(sum(e.amount), 0) INTO v_debt_wo
  FROM public.counter_debt_entries e
  WHERE e.store_id = v_store AND e.kind = 'write_off' AND public.money_day(e.created_at) BETWEEN p_from AND p_to
    AND NOT EXISTS (SELECT 1 FROM public.counter_debt_entries r WHERE r.store_id = v_store AND r.reverses_entry_id = e.id);

  -- Commission is a cost of the day the card money was taken: a payout's commission is split over the days it covers;
  -- card money not received yet (or from before the bank was started) is estimated at the rate, day by day.
  SELECT COALESCE(sum(pd.commission), 0) INTO v_comm_actual FROM public.bank_payout_days(v_store) pd
  WHERE pd.business_date BETWEEN p_from AND p_to;
  SELECT COALESCE(sum(round(greatest(c.total - c.received, 0) * v_rate / 100, 2)), 0) INTO v_comm_est
  FROM (
    SELECT i.business_date, sum(i.amount) AS total,
      COALESCE((SELECT sum(pd.card_amount) FROM public.bank_payout_days(v_store) pd
                WHERE pd.business_date = i.business_date), 0) AS received
    FROM public.bank_money_items(v_store) i
    WHERE i.method = 'card' AND i.business_date BETWEEN p_from AND p_to
    GROUP BY i.business_date
  ) c;

  -- Money in by method and day: till legs, courier cash and card, store pickup, deposits, debt repaid.
  WITH m AS (
    SELECT public.money_day(s.sold_at) AS day, p.method, p.amount FROM public.counter_sale_payments p
    JOIN public.counter_sales s ON s.id = p.sale_id
    WHERE p.store_id = v_store AND s.status = 'posted' AND p.amount > 0
    UNION ALL
    SELECT public.money_day(COALESCE(public.order_delivered_at(ho.order_id), h.accepted_at)), ho.method,
      CASE WHEN ho.method = 'card' THEN ho.card_amount ELSE ho.cash_expected END
    FROM public.courier_handover_orders ho
    JOIN public.courier_handovers h ON h.id = ho.handover_id
    WHERE ho.store_id = v_store AND ho.active AND h.status <> 'reopened'
    UNION ALL
    SELECT public.money_day(pp.created_at), pp.method, pp.amount FROM public.pickup_payments pp
    WHERE pp.store_id = v_store
    UNION ALL
    SELECT public.money_day(r.created_at), r.method, r.amount FROM public.reservation_payments r
    WHERE r.store_id = v_store
    UNION ALL
    SELECT public.money_day(e.created_at), e.method, e.amount FROM public.counter_debt_entries e
    WHERE e.store_id = v_store AND e.kind = 'repayment'
      AND NOT EXISTS (SELECT 1 FROM public.counter_debt_entries x WHERE x.reverses_entry_id = e.id)
    UNION ALL
    SELECT public.money_day(t.created_at), 'card_to_card', t.amount FROM public.order_transfers t
    WHERE t.store_id = v_store AND t.voided_at IS NULL
  ), mp AS (
    SELECT * FROM m WHERE m.day BETWEEN p_from AND p_to AND m.amount > 0
  )
  SELECT
    (SELECT COALESCE(jsonb_object_agg(x.method, x.total), '{}'::jsonb)
     FROM (SELECT mp.method, sum(mp.amount) AS total FROM mp GROUP BY mp.method) x),
    (SELECT COALESCE(jsonb_agg(jsonb_build_object('day', d.day, 'by_method', d.by_method) ORDER BY d.day DESC), '[]'::jsonb)
     FROM (SELECT y.day, jsonb_object_agg(y.method, y.total) AS by_method
           FROM (SELECT mp.day, mp.method, sum(mp.amount) AS total FROM mp GROUP BY mp.day, mp.method) y
           GROUP BY y.day) d)
  INTO v_in, v_days;

  v_revenue := (v_till ->> 'revenue')::numeric + (v_online ->> 'goods')::numeric
    + (v_online ->> 'delivery_fees')::numeric
    - (v_returns ->> 'goods')::numeric - (v_returns ->> 'delivery_fees')::numeric;
  v_cogs := (v_till ->> 'cogs')::numeric + (v_online ->> 'cogs')::numeric - (v_returns ->> 'cogs_back')::numeric;
  v_gross := v_revenue - v_cogs;
  RETURN jsonb_build_object(
    'from', p_from, 'to', p_to,
    'till', v_till,
    'online', v_online,
    'returns', v_returns,
    'refunds', v_refunds,
    'revenue', v_revenue,
    'cogs', v_cogs,
    'gross_profit', v_gross,
    'expenses', v_expenses,
    'expenses_total', v_exp_total,
    'commission_actual', v_comm_actual,
    'commission_estimated', v_comm_est,
    'commission_pct', v_rate,
    'debt_written_off', v_debt_wo,
    'net_profit', v_gross - v_exp_total - v_debt_wo - v_comm_actual - v_comm_est,
    'lines_without_cost', (v_till ->> 'lines_without_cost')::integer + (v_online ->> 'lines_without_cost')::integer,
    'money_in', v_in,
    'money_in_by_day', v_days);
END;
$function$;
