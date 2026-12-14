-- S8 money page (spec docs/archive/tasks/s8-money-page.md AC 11-13, rules §6 profit): the owner's money summary for a
-- period of business days (Asia/Baku), from <= to, at most 366 days (ST178). Owner only (ST170).
--   revenue: till sales posted, by the day sold (total after discounts); online orders delivered, by the day
--     delivered: goods (lines) minus the order discount minus the value of units the courier brought back, and the
--     delivery fee apart.
--   cost of goods: the unit cost kept on each sold line (S3) times the units kept; lines with no kept cost are
--     counted (lines_without_cost) and add nothing.
--   gross = revenue (goods + delivery fees) - cost of goods.
--   expenses: by category, by the day spent, without reversed ones.
--   commission: actual = each payout's commission split over the days it covers (by their card money); estimated =
--     card money of the period's days not yet received x the rate in Settings, rounded day by day.
--   net = gross - expenses - commission (actual + estimated).
--   money in by method: till legs by method, courier cash and terminal card, store pickup, deposits, debt repaid;
--   by day.
-- Returns (S11) are not in v1 S8: S11 adds them. Read only.

CREATE FUNCTION public.money_summary(p_from date, p_to date, p_session_user uuid)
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
  v_comm_actual numeric;
  v_comm_est numeric;
  v_in jsonb;
  v_days jsonb;
  v_revenue numeric;
  v_cogs numeric;
  v_gross numeric;
BEGIN
  PERFORM public.money_role(p_session_user, ARRAY['admin']);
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
    'net_profit', v_gross - v_exp_total - v_comm_actual - v_comm_est,
    'lines_without_cost', (v_till ->> 'lines_without_cost')::integer + (v_online ->> 'lines_without_cost')::integer,
    'money_in', v_in,
    'money_in_by_day', v_days);
END;
$function$;
REVOKE ALL ON FUNCTION public.money_summary(date, date, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.money_summary(date, date, uuid) TO service_role;

-- The owner's lists for the money page: expenses spent in the period (with whether each is reversed) and the bank's
-- latest payouts, movements and checks (50 each, newest first). Owner only (ST170).
CREATE FUNCTION public.money_activity(p_from date, p_to date, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
BEGIN
  PERFORM public.money_role(p_session_user, ARRAY['admin']);
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to OR p_to - p_from > 365 THEN
    RAISE EXCEPTION 'Pick a period of 1 to 366 days, from before to' USING ERRCODE = 'ST178';
  END IF;
  RETURN jsonb_build_object(
    'expenses', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', x.id, 'category', x.category, 'amount', x.amount,
        'paid_from', x.paid_from, 'spent_on', x.spent_on, 'note', x.note, 'person_id', x.person_id,
        'actor_id', x.actor_id, 'created_at', x.created_at,
        'reversed', EXISTS (SELECT 1 FROM public.expenses r WHERE r.reverses_id = x.id))
        ORDER BY x.spent_on DESC, x.created_at DESC)
      FROM public.expenses x
      WHERE x.store_id = v_store AND x.kind = 'expense' AND x.spent_on BETWEEN p_from AND p_to), '[]'::jsonb),
    'payouts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', p.id, 'days', p.days, 'card_amount', p.card_amount,
        'received_amount', p.received_amount, 'commission', p.commission, 'created_at', p.created_at,
        'reversed', EXISTS (SELECT 1 FROM public.bank_payouts r WHERE r.reverses_id = p.id))
        ORDER BY p.created_at DESC)
      FROM (SELECT * FROM public.bank_payouts b WHERE b.store_id = v_store AND b.kind = 'payout'
            ORDER BY b.created_at DESC LIMIT 50) p), '[]'::jsonb),
    'movements', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', m.id, 'kind', m.kind, 'amount', m.amount, 'reason', m.reason,
        'created_at', m.created_at,
        'reversed', EXISTS (SELECT 1 FROM public.bank_movements r WHERE r.reverses_id = m.id))
        ORDER BY m.created_at DESC)
      FROM (SELECT * FROM public.bank_movements b WHERE b.store_id = v_store AND b.kind <> 'reversal'
            ORDER BY b.created_at DESC LIMIT 50) m), '[]'::jsonb),
    'checks', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'actual_balance', c.actual_balance,
        'expected_balance', c.expected_balance, 'difference', c.difference, 'reason', c.reason, 'note', c.note,
        'created_at', c.created_at) ORDER BY c.created_at DESC)
      FROM (SELECT * FROM public.bank_checks b WHERE b.store_id = v_store
            ORDER BY b.created_at DESC LIMIT 50) c), '[]'::jsonb));
END;
$function$;
REVOKE ALL ON FUNCTION public.money_activity(date, date, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.money_activity(date, date, uuid) TO service_role;
