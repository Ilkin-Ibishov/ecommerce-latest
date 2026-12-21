-- #407 PR 2 (docs/design-notes/bank-commission-407.md §5, §10): bank_money_items carries channel_id, pos_channel_id,
-- stream, commission_est, and the 'installment' method; bank_expected and money_summary read stored estimates so
-- changing a rate never rewrites past estimates.
-- Rows with channel_id IS NULL (only possible before PR 4/5 updates write paths) still fall back to
-- bank_settings.commission_pct; rows with channel_id IS NOT NULL use stored commission_est strictly (NULL = not set).
-- Sources: bank_money_items & bank_expected from 20261216120300_s8_bank_functions.sql;
--          money_summary from 20261221110000_rbac_money_functions.sql.
-- Rollback: supabase/rollbacks/20261221170300_bank_money_stored_estimates.down.sql

DROP FUNCTION public.bank_money_items(uuid);

CREATE FUNCTION public.bank_money_items(p_store_id uuid)
RETURNS TABLE (
  source text,
  method text,
  business_date date,
  amount numeric,
  channel_id uuid,
  pos_channel_id uuid,
  stream text,
  commission_est numeric
)
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT 'till'::text, p.method, public.money_day(s.sold_at), p.amount,
    p.channel_id,
    COALESCE(pc.pos_channel_id, p.channel_id),
    CASE
      WHEN p.method = 'card_to_card' THEN NULL
      WHEN pc.kind = 'installment' THEN 'installment:' || p.channel_id::text
      ELSE 'card'
    END,
    p.commission_est
  FROM public.counter_sale_payments p
  JOIN public.counter_sales s ON s.id = p.sale_id
  LEFT JOIN public.payment_channels pc ON pc.id = p.channel_id
  WHERE p.store_id = p_store_id AND s.status = 'posted'
    AND p.method IN ('card', 'installment', 'card_to_card') AND p.amount > 0
  UNION ALL
  SELECT 'courier'::text, 'card'::text,
    public.money_day(COALESCE(public.order_delivered_at(ho.order_id), h.accepted_at)), ho.card_amount,
    ho.channel_id, ho.channel_id, 'card'::text, ho.commission_est
  FROM public.courier_handover_orders ho
  JOIN public.courier_handovers h ON h.id = ho.handover_id
  WHERE ho.store_id = p_store_id AND ho.active AND h.status <> 'reopened' AND ho.method = 'card'
    AND ho.card_amount > 0
  UNION ALL
  SELECT 'deposit'::text, r.method, public.money_day(r.created_at), r.amount,
    r.channel_id, r.channel_id,
    CASE WHEN r.method = 'card' THEN 'card'::text END,
    r.commission_est
  FROM public.reservation_payments r
  WHERE r.store_id = p_store_id AND r.method IN ('card', 'card_to_card')
  UNION ALL
  SELECT 'debt_repayment'::text, e.method, public.money_day(e.created_at), e.amount,
    e.channel_id, e.channel_id,
    CASE WHEN e.method = 'card' THEN 'card'::text END,
    e.commission_est
  FROM public.counter_debt_entries e
  WHERE e.store_id = p_store_id AND e.kind = 'repayment' AND e.method IN ('card', 'card_to_card')
    AND NOT EXISTS (SELECT 1 FROM public.counter_debt_entries x WHERE x.reverses_entry_id = e.id)
  UNION ALL
  SELECT 'pickup'::text, 'card'::text, public.money_day(pp.created_at), pp.amount,
    pp.channel_id, pp.channel_id, 'card'::text, pp.commission_est
  FROM public.pickup_payments pp
  WHERE pp.store_id = p_store_id AND pp.method = 'card'
  UNION ALL
  -- S11: card, installment and kartdan karta given back on a posted return, negative, on the day posted.
  SELECT 'return_refund'::text, rf.method, public.money_day(r.posted_at), -rf.amount,
    rf.channel_id,
    COALESCE(pc.pos_channel_id, rf.channel_id),
    CASE
      WHEN rf.method = 'card_to_card' THEN NULL
      WHEN pc.kind = 'installment' THEN 'installment:' || rf.channel_id::text
      ELSE 'card'
    END,
    CASE WHEN rf.method IN ('card', 'installment') THEN -rf.commission_reversed ELSE 0 END
  FROM public.customer_return_refunds rf
  JOIN public.customer_returns r ON r.id = rf.return_id
  LEFT JOIN public.payment_channels pc ON pc.id = rf.channel_id
  WHERE rf.store_id = p_store_id AND r.status = 'posted'
    AND rf.method IN ('card', 'installment', 'card_to_card')
  UNION ALL
  SELECT 'order_transfer'::text, 'card_to_card'::text, public.money_day(t.created_at), t.amount,
    NULL::uuid, NULL::uuid, NULL::text, 0::numeric
  FROM public.order_transfers t
  WHERE t.store_id = p_store_id AND t.voided_at IS NULL
$function$;
REVOKE ALL ON FUNCTION public.bank_money_items(uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;

CREATE OR REPLACE FUNCTION public.bank_expected(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
DECLARE
  v_start public.bank_checks%ROWTYPE;
  v_last public.bank_checks%ROWTYPE;
  v_now jsonb;
  v_since jsonb := '{}'::jsonb;
  v_sum numeric := 0;
  v_key text;
  v_val text;
  v_delta numeric;
  v_rate numeric;
  v_days jsonb;
  v_transit numeric;
  v_transit_comm numeric;
BEGIN
  SELECT c.* INTO v_start FROM public.bank_checks c WHERE c.store_id = p_store_id AND c.kind = 'start';
  SELECT s.commission_pct INTO v_rate FROM public.bank_settings s WHERE s.store_id = p_store_id;
  v_rate := COALESCE(v_rate, 0);
  IF v_start.id IS NULL THEN
    RETURN jsonb_build_object('started', false, 'commission_pct', v_rate);
  END IF;
  SELECT c.* INTO v_last FROM public.bank_checks c
  WHERE c.store_id = p_store_id
    AND NOT EXISTS (SELECT 1 FROM public.bank_checks n WHERE n.prev_check_id = c.id);
  v_now := public.bank_totals(p_store_id);
  FOR v_key, v_val IN SELECT t.key, t.value FROM jsonb_each_text(v_now) t LOOP
    v_delta := v_val::numeric - COALESCE((v_last.totals ->> v_key)::numeric, 0);
    v_since := v_since || jsonb_build_object(v_key, v_delta);
    v_sum := v_sum + v_delta;
  END LOOP;
  -- A day is received when payouts took all of its card money; what is left (card money recorded after its payout)
  -- is in transit again. Stored payment estimates are used when present; NULL means a channel has no rate set.
  SELECT COALESCE(jsonb_agg(jsonb_build_object('day', d.business_date, 'card_total', d.total,
      'by_source', d.by_source, 'received_card', d.received, 'remaining', greatest(d.total - d.received, 0),
      'paid', d.total - d.received <= 0,
      'estimated_commission', CASE
        WHEN d.total - d.received <= 0 THEN NULL
        WHEN d.has_missing_rate OR d.est_comm IS NULL THEN NULL
        WHEN d.received = 0 THEN GREATEST(d.est_comm, 0)
        ELSE round(GREATEST(d.est_comm, 0) * (d.total - d.received) / NULLIF(d.total, 0), 2)
      END)
      ORDER BY d.business_date DESC), '[]'::jsonb),
    COALESCE(sum(d.total - d.received) FILTER (WHERE d.total - d.received > 0), 0),
    COALESCE(sum(CASE
      WHEN d.total - d.received <= 0 THEN 0
      WHEN d.est_comm IS NULL THEN 0
      WHEN d.received = 0 THEN GREATEST(d.est_comm, 0)
      ELSE round(GREATEST(d.est_comm, 0) * (d.total - d.received) / NULLIF(d.total, 0), 2)
    END), 0)
    INTO v_days, v_transit, v_transit_comm
  FROM (
    SELECT g.business_date, sum(g.total) AS total, jsonb_object_agg(g.source, g.total) AS by_source,
      sum(g.est_comm) AS est_comm,
      bool_or(g.has_missing_rate) AS has_missing_rate,
      COALESCE((SELECT sum(pd.card_amount) FROM public.bank_payout_days(p_store_id) pd
                WHERE pd.business_date = g.business_date), 0) AS received
    FROM (
      SELECT i.business_date, i.source, sum(i.amount) AS total,
        bool_or(i.channel_id IS NOT NULL AND i.commission_est IS NULL AND i.source <> 'return_refund') AS has_missing_rate,
        sum(CASE
          WHEN i.channel_id IS NOT NULL THEN i.commission_est
          WHEN i.source <> 'return_refund' THEN round(i.amount * v_rate / 100, 2)
          ELSE 0
        END) AS est_comm
      FROM public.bank_money_items(p_store_id) i
      WHERE i.method IN ('card', 'installment') AND i.business_date >= public.money_day(v_start.created_at) - 5
      GROUP BY i.business_date, i.source
    ) g
    GROUP BY g.business_date
  ) d;
  RETURN jsonb_build_object(
    'started', true,
    'commission_pct', v_rate,
    'started_at', v_start.created_at,
    'first_card_day', public.money_day(v_start.created_at) - 5,
    'last_check_id', v_last.id,
    'last_check_kind', v_last.kind,
    'last_check_at', v_last.created_at,
    'last_check_balance', v_last.actual_balance,
    'last_check_difference', v_last.difference,
    'totals', v_now,
    'since', v_since,
    'expected_in_bank', (v_last.actual_balance + v_sum)::numeric(14,2),
    'in_transit', v_transit::numeric(14,2),
    'in_transit_commission', v_transit_comm,
    'expected_total', (v_last.actual_balance + v_sum + v_transit - v_transit_comm)::numeric(14,2),
    'card_days', v_days);
END;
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

  -- Commission is a cost of the day the card/installment money was taken: a payout's commission is split over the
  -- days it covers; money not received yet uses the stored payment estimate (less commission_reversed on refunds).
  SELECT COALESCE(sum(pd.commission), 0) INTO v_comm_actual FROM public.bank_payout_days(v_store) pd
  WHERE pd.business_date BETWEEN p_from AND p_to;
  SELECT COALESCE(sum(
    CASE
      WHEN c.received = 0 THEN c.est_comm
      WHEN c.total - c.received <= 0 THEN 0
      ELSE round(c.est_comm * (c.total - c.received) / NULLIF(c.total, 0), 2)
    END
  ), 0) INTO v_comm_est
  FROM (
    SELECT i.business_date,
      sum(i.amount) AS total,
      COALESCE(sum(
        CASE
          WHEN i.channel_id IS NOT NULL THEN i.commission_est
          WHEN i.source <> 'return_refund' THEN round(i.amount * v_rate / 100, 2)
          ELSE 0
        END
      ), 0) AS est_comm,
      COALESCE((SELECT sum(pd.card_amount) FROM public.bank_payout_days(v_store) pd
                WHERE pd.business_date = i.business_date), 0) AS received
    FROM public.bank_money_items(v_store) i
    WHERE i.method IN ('card', 'installment') AND i.business_date BETWEEN p_from AND p_to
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
