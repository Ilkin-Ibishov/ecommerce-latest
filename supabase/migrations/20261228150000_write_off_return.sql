-- #807 (docs/rules/05-counter.md §5): "a return of a debt sale first lowers the debt; only the part already paid goes
-- back as money". A write-off is no payment, yet counter_return_split gave the written-off part of a returned debt sale
-- back as cash. Now:
-- 1. customer_return_refunds takes a fifth method, 'write_off': the part of the refund that comes off a written-off
--    debt. It is no money (no till, bank or debt entry); existing rows keep their methods.
-- 2. counter_sale_write_off_shares / counter_sale_write_off_left (new, internal): how much of each debt sale the owner
--    wrote off, settled oldest first as counter_customer_debts does, and what of it returns have not taken yet (never
--    more than the customer's write-offs less every write_off refund, so no write-off is used twice).
--    counter_return_split takes the sale's written-off part first, then the debt still owed, then money as before.
--    Source: 20261216110200_s11_return_plan.sql.
-- 3. get_loss_report and money_summary: a write_off refund takes its amount off the debt write-off loss on the
--    return's day (the goods came back). Source: 20261228130000_debt_write_off_loss.sql.
-- 4. reverse_counter_debt_entry refuses (ST092) a write-off or repayment reversal that would leave any of the customer's
--    sales with less written off than its returns already took off it, or once a return of one of their debt sales posted after it. Source: 20261221110300_rbac_counter_sale_functions.sql.
-- 5. exchange_needs and post_return_by_exchange skip the 'write_off' row: no money goes out for it; the exchange takes
--    the debt lock before reading the split.
--    Sources: 20261216130200_exchange_without_approval.sql, 20261221110400_rbac_return_functions.sql.
-- customer_return_post needs no change: it writes the split's rows and a debt entry for the 'debt' row only.
-- Signatures, SECURITY DEFINER, search_path, owners, comments and grants unchanged. The same on an empty database and
-- on one with rows.
-- Rollback: supabase/rollbacks/20261228150000_write_off_return.down.sql

ALTER TABLE public.customer_return_refunds DROP CONSTRAINT customer_return_refunds_method_check;
ALTER TABLE public.customer_return_refunds ADD CONSTRAINT customer_return_refunds_method_check
  CHECK (method IN ('cash', 'card', 'card_to_card', 'debt', 'write_off'));

-- How much of each of a customer's debt sales the owner wrote off. Debt is pooled per customer and settled oldest
-- first (counter_customer_debts): sales in the order of their debt date, each less its own returns' debt entries, and
-- repayments and write-offs (reversed ones and reversals left out) in the order they were made. A write-off's share of a sale is where
-- the two running totals overlap. p_skip leaves one entry out, to ask what the shares would be after reversing it.
CREATE FUNCTION public.counter_sale_write_off_shares(p_store uuid, p_customer uuid, p_skip uuid DEFAULT NULL)
RETURNS TABLE (sale_id uuid, share numeric)
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  WITH s AS (
    -- A 'return' entry belongs to its own sale: it takes that sale's debt off before the rest is matched.
    SELECT cs.id AS sale_id, COALESCE(cs.resolved_at, cs.posting_date) AS dated,
      p.amount - COALESCE((SELECT sum(x.amount) FROM public.counter_debt_entries x
                           JOIN public.customer_returns r ON r.id = x.return_id
                           WHERE x.kind = 'return' AND r.sale_id = cs.id), 0) AS amount
    FROM public.counter_sales cs
    JOIN public.counter_sale_payments p ON p.sale_id = cs.id AND p.method = 'debt'
    WHERE cs.store_id = p_store AND cs.customer_id = p_customer AND cs.status = 'posted'
  ), d AS (
    SELECT s.sale_id, s.amount, sum(s.amount) OVER (ORDER BY s.dated, s.sale_id) AS hi FROM s
  ), e AS (
    SELECT x.kind, x.amount, sum(x.amount) OVER (ORDER BY x.created_at, x.id) AS hi
    FROM public.counter_debt_entries x
    WHERE x.store_id = p_store AND x.customer_id = p_customer AND x.kind IN ('repayment', 'write_off')
      AND x.id IS DISTINCT FROM p_skip
      AND NOT EXISTS (SELECT 1 FROM public.counter_debt_entries r WHERE r.reverses_entry_id = x.id)
  )
  SELECT d.sale_id,
    COALESCE((SELECT sum(GREATEST(0, LEAST(d.hi, e.hi) - GREATEST(d.hi - d.amount, e.hi - e.amount)))
              FROM e WHERE e.kind = 'write_off'), 0)::numeric(12,2)
  FROM d
$function$;
REVOKE ALL ON FUNCTION public.counter_sale_write_off_shares(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated, store_api;

-- What a sale's write-off share still holds: its share less the write_off refunds its posted returns already took,
-- and never more than the customer's write-offs less every write_off refund they had, so a share that moves to
-- another sale after a later return (a return entry changes the oldest-first matching) can never be used twice.
CREATE FUNCTION public.counter_sale_write_off_left(p_sale uuid, p_skip uuid DEFAULT NULL)
RETURNS numeric
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT LEAST(
    COALESCE((SELECT sh.share FROM public.counter_sale_write_off_shares(cs.store_id, cs.customer_id, p_skip) sh
              WHERE sh.sale_id = cs.id), 0)
      - (SELECT COALESCE(sum(rf.amount), 0) FROM public.customer_return_refunds rf
         JOIN public.customer_returns r ON r.id = rf.return_id
         WHERE r.sale_id = cs.id AND r.status = 'posted' AND rf.method = 'write_off'),
    (SELECT COALESCE(sum(e.amount), 0) FROM public.counter_debt_entries e
     WHERE e.store_id = cs.store_id AND e.customer_id = cs.customer_id AND e.kind = 'write_off'
       AND e.id IS DISTINCT FROM p_skip
       AND NOT EXISTS (SELECT 1 FROM public.counter_debt_entries x WHERE x.reverses_entry_id = e.id))
      - (SELECT COALESCE(sum(rf.amount), 0) FROM public.customer_return_refunds rf
         JOIN public.customer_returns r ON r.id = rf.return_id
         JOIN public.counter_sales s2 ON s2.id = r.sale_id
         WHERE s2.store_id = cs.store_id AND s2.customer_id = cs.customer_id AND r.status = 'posted'
           AND rf.method = 'write_off'))::numeric(12,2)
  FROM public.counter_sales cs WHERE cs.id = p_sale AND cs.customer_id IS NOT NULL
$function$;
REVOKE ALL ON FUNCTION public.counter_sale_write_off_left(uuid, uuid) FROM PUBLIC, anon, authenticated, store_api;

CREATE OR REPLACE FUNCTION public.counter_return_split(p_sale uuid, p_total numeric)
RETURNS TABLE (method text, amount numeric)
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
DECLARE
  v_rem numeric(12,2) := p_total;
  v_customer uuid;
  v_leg numeric(12,2);
  v_prior numeric(12,2);
  v_balance numeric(12,2);
  v_take numeric(12,2);
  v_wo numeric(12,2);
  v_cash_extra numeric(12,2) := 0;
  v_m text;
BEGIN
  SELECT cs.customer_id INTO v_customer FROM public.counter_sales cs WHERE cs.id = p_sale;
  FOREACH v_m IN ARRAY ARRAY['debt', 'card', 'card_to_card', 'cash'] LOOP
    SELECT COALESCE(sum(p.amount), 0) INTO v_leg
    FROM public.counter_sale_payments p WHERE p.sale_id = p_sale AND p.method = v_m;
    -- #807: the debt leg is used up by both what lowered the debt and what came off a written-off debt.
    SELECT COALESCE(sum(rf.amount), 0) INTO v_prior
    FROM public.customer_return_refunds rf
    JOIN public.customer_returns r ON r.id = rf.return_id
    WHERE r.sale_id = p_sale AND r.status = 'posted'
      AND (rf.method = v_m OR (v_m = 'debt' AND rf.method = 'write_off'));
    v_take := LEAST(v_rem, GREATEST(v_leg - v_prior, 0));
    IF v_m = 'debt' AND v_take > 0 THEN
      IF v_customer IS NULL THEN
        v_take := 0;
      ELSE
        -- #807 (§5): a write-off is no payment. The part of this sale's debt the owner wrote off comes off the
        -- write-off first (no money, no debt entry), so it never lowers another debt nor goes back as cash.
        v_wo := LEAST(v_take, GREATEST(COALESCE(public.counter_sale_write_off_left(p_sale), 0), 0));
        IF v_wo > 0 THEN
          method := 'write_off';
          amount := v_wo;
          RETURN NEXT;
          v_rem := v_rem - v_wo;
          v_take := v_take - v_wo;
        END IF;
        -- Rules §5: only the debt still owed is lowered; what the customer already repaid goes back as money.
        SELECT d.balance INTO v_balance
        FROM public.counter_customer_debts(public.default_store_id(), v_customer) d;
        v_take := LEAST(v_take, GREATEST(COALESCE(v_balance, 0), 0));
      END IF;
    END IF;
    IF v_take > 0 THEN
      method := v_m;
      amount := v_take;
      IF v_m = 'cash' THEN
        v_cash_extra := v_take;
      ELSE
        RETURN NEXT;
      END IF;
      v_rem := v_rem - v_take;
    END IF;
  END LOOP;
  IF v_cash_extra + v_rem > 0 THEN
    method := 'cash';
    amount := v_cash_extra + v_rem;
    RETURN NEXT;
  END IF;
END;
$function$;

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
    SELECT COALESCE(cr.resolved_by, cr.created_by), 'debt_write_off'::text, NULL::text, 0::numeric, -rf.amount
    FROM public.customer_return_refunds rf
    JOIN public.customer_returns cr ON cr.id = rf.return_id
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
  -- #807 (§5): a return of a written-off debt sale gives no money back for that part; the goods came back, so the
  -- return's write_off refund takes it off the write-off loss on the return's day.
  v_debt_wo := v_debt_wo - (
    SELECT COALESCE(sum(rf.amount), 0) FROM public.customer_return_refunds rf
    JOIN public.customer_returns cr ON cr.id = rf.return_id
    WHERE rf.store_id = v_store AND rf.method = 'write_off' AND cr.status = 'posted'
      AND public.money_day(cr.posted_at) BETWEEN p_from AND p_to);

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

CREATE OR REPLACE FUNCTION public.reverse_counter_debt_entry(p_entry_id uuid, p_reason text, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
  v_entry public.counter_debt_entries%ROWTYPE;
  v_role text;
  v_id uuid;
BEGIN
  PERFORM public.assert_row_in_store('counter_debt_entries', p_entry_id);
  v_store := public.default_store_id();
  v_role := public.require_permission(p_session_user, ARRAY['money.out']);
  IF COALESCE(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'A reversal needs a reason' USING ERRCODE = 'ST090';
  END IF;
  PERFORM public.counter_debt_lock(v_store);
  SELECT e.* INTO v_entry FROM public.counter_debt_entries e WHERE e.id = p_entry_id AND e.store_id = v_store;
  IF NOT FOUND OR v_entry.kind IN ('reversal', 'return')
     OR EXISTS (SELECT 1 FROM public.counter_debt_entries r WHERE r.reverses_entry_id = p_entry_id) THEN
    RAISE EXCEPTION 'Debt entry % cannot be reversed', p_entry_id USING ERRCODE = 'ST092';
  END IF;
  -- #807: a write-off that returns already took off (goods back) cannot be reversed past that, or the loss would go
  -- below zero and the customer would owe for goods they gave back.
  -- Reversing a repayment moves later write-offs onto older sales, so it is checked the same way. And once a return
  -- of the customer's debt sales posted after the entry, that return may already have given its money back or used its
  -- write-off, so the entry stays (a reversal is for a mistake, found before the goods come back).
  IF v_entry.kind IN ('repayment', 'write_off') AND (
       EXISTS (SELECT 1 FROM public.counter_sales cs
               WHERE cs.store_id = v_store AND cs.customer_id = v_entry.customer_id
                 AND public.counter_sale_write_off_left(cs.id, p_entry_id) < 0)
       OR EXISTS (SELECT 1 FROM public.customer_returns r
                  JOIN public.counter_sales cs ON cs.id = r.sale_id
                  WHERE cs.store_id = v_store AND cs.customer_id = v_entry.customer_id AND r.status = 'posted'
                    AND r.posted_at > v_entry.created_at
                    AND EXISTS (SELECT 1 FROM public.counter_sale_payments p
                                WHERE p.sale_id = cs.id AND p.method = 'debt'))) THEN
    RAISE EXCEPTION 'Debt entry % cannot be reversed', p_entry_id USING ERRCODE = 'ST092';
  END IF;
  INSERT INTO public.counter_debt_entries (store_id, customer_id, kind, amount, reason, reverses_entry_id, actor_id)
  VALUES (v_store, v_entry.customer_id, 'reversal', v_entry.amount, trim(p_reason), p_entry_id, p_session_user)
  RETURNING id INTO v_id;
  RETURN (SELECT to_jsonb(d) || jsonb_build_object('entry_id', v_id)
          FROM public.counter_customer_debts(v_store, v_entry.customer_id) d);
END;
$function$;

CREATE OR REPLACE FUNCTION public.exchange_needs(p_return uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('method', s.method, 'amount', s.amount)
    ORDER BY array_position(ARRAY['debt', 'card', 'card_to_card', 'cash'], s.method)), '[]'::jsonb)
  FROM public.customer_returns r
  CROSS JOIN LATERAL public.counter_return_split(r.sale_id, r.refund_total) s
  WHERE r.id = p_return AND r.store_id = public.default_store_id() AND r.source = 'counter_sale'
    AND s.method <> 'write_off' -- #807: no money goes out for the written-off part, so it needs nothing back
$function$;

CREATE OR REPLACE FUNCTION public.post_return_by_exchange(p_return uuid, p_sale_number bigint, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_all boolean;
  v_r public.customer_returns%ROWTYPE;
  v_old public.counter_sales%ROWTYPE;
  v_new public.counter_sales%ROWTYPE;
  v_need record;
  v_paid numeric(12,2);
BEGIN
  PERFORM public.assert_row_in_store('customer_returns', p_return);
  PERFORM public.require_permission(p_actor, ARRAY['orders.manage', 'counter.manage']);
  v_all := public.has_permission(p_actor, 'refunds.approve');
  SELECT r.* INTO v_r FROM public.customer_returns r WHERE r.id = p_return;
  IF NOT FOUND OR (NOT v_all AND v_r.created_by <> p_actor) THEN
    RAISE EXCEPTION 'Return not found' USING ERRCODE = 'ST016';
  END IF;
  IF v_r.source <> 'counter_sale' THEN
    RAISE EXCEPTION 'Only a till return is settled by a new till sale' USING ERRCODE = 'ST180';
  END IF;
  -- Lock order as in approve_customer_return: the sale rows first (by id), then the return.
  PERFORM 1 FROM public.counter_sales cs
  WHERE cs.id IN (v_r.sale_id, (SELECT x.id FROM public.counter_sales x
                                WHERE x.store_id = v_store AND x.sale_number = p_sale_number))
  ORDER BY cs.id
  FOR UPDATE;
  SELECT cs.* INTO v_old FROM public.counter_sales cs WHERE cs.id = v_r.sale_id;
  SELECT cs.* INTO v_new FROM public.counter_sales cs WHERE cs.store_id = v_store AND cs.sale_number = p_sale_number;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale % not found', p_sale_number USING ERRCODE = 'ST180';
  END IF;
  SELECT r.* INTO v_r FROM public.customer_returns r WHERE r.id = p_return FOR UPDATE;
  IF v_r.status <> 'needs_owner' THEN
    RAISE EXCEPTION 'Return % is not waiting for approval', v_r.return_number USING ERRCODE = 'ST163';
  END IF;
  IF v_old.status <> 'posted' THEN
    RAISE EXCEPTION 'The returned sale is %; this return can only be rejected', v_old.status USING ERRCODE = 'ST164';
  END IF;
  IF v_new.id = v_old.id OR v_new.status <> 'posted' OR v_new.created_at < v_r.created_at
     OR (NOT v_all AND v_new.cashier_id <> p_actor) THEN
    RAISE EXCEPTION 'The exchange needs a posted sale rung up after the return%',
      CASE WHEN NOT v_all THEN ' by the same seller' ELSE '' END USING ERRCODE = 'ST181';
  END IF;
  IF EXISTS (SELECT 1 FROM public.customer_returns r WHERE r.exchange_sale_id = v_new.id)
     OR EXISTS (SELECT 1 FROM public.customer_returns r WHERE r.sale_id = v_new.id AND r.status <> 'rejected') THEN
    RAISE EXCEPTION 'Sale % already settled an exchange or has a return', v_new.sale_number USING ERRCODE = 'ST181';
  END IF;
  -- #807: the split reads the customer's debt and write-offs, so take the debt lock before it, as posting does;
  -- the written-off part gives no money back, so the new sale needs nothing for it.
  IF EXISTS (SELECT 1 FROM public.counter_sale_payments p WHERE p.sale_id = v_old.id AND p.method = 'debt') THEN
    PERFORM public.counter_debt_lock(v_store);
  END IF;
  FOR v_need IN SELECT s.method, s.amount FROM public.counter_return_split(v_old.id, v_r.refund_total) s
                WHERE s.method <> 'write_off' LOOP
    SELECT COALESCE(sum(p.amount), 0) INTO v_paid
    FROM public.counter_sale_payments p WHERE p.sale_id = v_new.id AND p.method = v_need.method;
    IF v_paid < v_need.amount
       OR (v_need.method = 'debt' AND v_new.customer_id IS DISTINCT FROM v_old.customer_id) THEN
      RAISE EXCEPTION 'Money would go out: the new sale must take at least % AZN by %', v_need.amount,
        v_need.method || CASE WHEN v_need.method = 'debt' THEN ' for the same customer' ELSE '' END
        USING ERRCODE = 'ST182';
    END IF;
  END LOOP;
  UPDATE public.customer_returns
  SET status = 'posted', posted_at = now(), resolved_by = p_actor, resolved_at = now(), exchange_sale_id = v_new.id
  WHERE id = p_return;
  PERFORM public.customer_return_post(p_return, p_actor);
  RETURN public.customer_return_json(p_return) || jsonb_build_object('exchange_sale_number', v_new.sale_number);
END;
$function$;
