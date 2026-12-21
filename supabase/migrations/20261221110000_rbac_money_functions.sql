-- #539 F3 (docs/design-notes/rbac-v1.md §9.3, §4.3, Appendix B rows 7, 31, 33, 39-41, 47, 51, 52, 55, 59, 64;
-- S41, S43): the money page functions check permissions instead of money_role. Reads need money.view, bank
-- writes money.manage, reversals money.out. record_expense needs counter.manage or money.out; without money.out the
-- seller rule stays (cash, today, ST170). set_bank_commission stays owner-only (§4.4): RB002 (403 owner_only) instead of ST170.
-- Each body is copied from its latest definition (named per function); only the role checks change. Signatures,
-- SECURITY DEFINER/INVOKER, search_path and grants are unchanged (CREATE OR REPLACE keeps grants). A pure refusal is
-- now RB001 (403 missing_permission, from require_permission); outcome branches keep their codes. Every function that
-- checks a permission carries COMMENT 'perm:<expr>' (registry RPC_PERMISSIONS, §9.1). No rows change, so this applies
-- to an empty database and to one with data.
-- Rollback: supabase/rollbacks/20261221110000_rbac_money_functions.down.sql

-- bank_state: source 20261216120300_s8_bank_functions.sql.
CREATE OR REPLACE FUNCTION public.bank_state(p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['money.view']);
  RETURN public.bank_expected(public.default_store_id());
END;
$function$;
COMMENT ON FUNCTION public.bank_state(uuid) IS 'perm:money.view';

-- money_activity: source 20261216120500_s8_money_summary.sql.
CREATE OR REPLACE FUNCTION public.money_activity(p_from date, p_to date, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['money.view']);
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
COMMENT ON FUNCTION public.money_activity(date, date, uuid) IS 'perm:money.view';

-- money_summary: source 20261216120500_s8_money_summary.sql.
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
COMMENT ON FUNCTION public.money_summary(date, date, uuid) IS 'perm:money.view';

-- record_bank_check: source 20261216120300_s8_bank_functions.sql.
CREATE OR REPLACE FUNCTION public.record_bank_check(p_actual numeric, p_reason text, p_note text, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_state jsonb;
  v_expected numeric;
  v_diff numeric;
  v_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
  v_row public.bank_checks%ROWTYPE;
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['money.manage']);
  IF p_actual IS NULL OR p_actual <> round(p_actual, 2) OR abs(p_actual) > 999999999999 THEN
    RAISE EXCEPTION 'The balance must be an amount with at most two decimals' USING ERRCODE = 'ST176';
  END IF;
  IF v_reason IS NOT NULL AND v_reason NOT IN ('in_transit', 'commission_difference', 'unrecorded_expense', 'unknown') THEN
    RAISE EXCEPTION 'Unknown reason %', v_reason USING ERRCODE = 'ST176';
  END IF;
  IF p_note IS NOT NULL AND char_length(p_note) > 500 THEN
    RAISE EXCEPTION 'A note has at most 500 characters' USING ERRCODE = 'ST176';
  END IF;
  PERFORM public.bank_lock(v_store);
  v_state := public.bank_expected(v_store);
  IF NOT (v_state ->> 'started')::boolean THEN
    RAISE EXCEPTION 'The bank is not started yet' USING ERRCODE = 'ST173';
  END IF;
  v_expected := (v_state ->> 'expected_in_bank')::numeric;
  v_diff := p_actual - v_expected;
  IF v_diff <> 0 AND v_reason IS NULL THEN
    RAISE EXCEPTION 'A difference of % needs a reason', v_diff USING ERRCODE = 'ST176';
  END IF;
  INSERT INTO public.bank_checks (store_id, kind, prev_check_id, actual_balance, expected_balance, difference, reason,
    note, totals, actor_id)
  VALUES (v_store, 'check', (v_state ->> 'last_check_id')::uuid, p_actual, v_expected, v_diff,
    CASE WHEN v_diff <> 0 THEN v_reason END, NULLIF(trim(COALESCE(p_note, '')), ''), v_state -> 'totals',
    p_session_user)
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row) || jsonb_build_object('since', v_state -> 'since');
END;
$function$;
COMMENT ON FUNCTION public.record_bank_check(numeric, text, text, uuid) IS 'perm:money.manage';

-- record_bank_movement: source 20261216120300_s8_bank_functions.sql.
CREATE OR REPLACE FUNCTION public.record_bank_movement(p_kind text, p_amount numeric, p_reason text, p_client_key uuid, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_prev public.bank_movements%ROWTYPE;
  v_row public.bank_movements%ROWTYPE;
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['money.manage']);
  IF p_kind IS NULL OR p_kind NOT IN ('transfer_in', 'transfer_out') THEN
    RAISE EXCEPTION 'Unknown bank movement %', p_kind USING ERRCODE = 'ST174';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) OR p_amount > 9999999999 THEN
    RAISE EXCEPTION 'An amount must be above 0 with at most two decimals' USING ERRCODE = 'ST174';
  END IF;
  IF COALESCE(trim(p_reason), '') = '' OR char_length(p_reason) > 500 THEN
    RAISE EXCEPTION 'A bank movement needs a reason of at most 500 characters' USING ERRCODE = 'ST174';
  END IF;
  PERFORM public.bank_lock(v_store);
  IF NOT EXISTS (SELECT 1 FROM public.bank_checks c WHERE c.store_id = v_store) THEN
    RAISE EXCEPTION 'The bank is not started yet' USING ERRCODE = 'ST173';
  END IF;
  IF p_client_key IS NOT NULL THEN
    SELECT m.* INTO v_prev FROM public.bank_movements m WHERE m.store_id = v_store AND m.client_key = p_client_key;
    IF FOUND THEN
      IF v_prev.kind <> p_kind OR v_prev.amount <> p_amount OR v_prev.reason <> trim(p_reason) THEN
        RAISE EXCEPTION 'This request key was used for another movement' USING ERRCODE = 'ST174';
      END IF;
      RETURN to_jsonb(v_prev) || jsonb_build_object('replayed', true);
    END IF;
  END IF;
  INSERT INTO public.bank_movements (store_id, kind, amount, reason, actor_id, client_key)
  VALUES (v_store, p_kind, p_amount, trim(p_reason), p_session_user, p_client_key)
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;
COMMENT ON FUNCTION public.record_bank_movement(text, numeric, text, uuid, uuid) IS 'perm:money.manage';

-- record_bank_payout: source 20261216120300_s8_bank_functions.sql.
CREATE OR REPLACE FUNCTION public.record_bank_payout(p_days date[], p_received numeric, p_client_key uuid, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_state jsonb;
  v_days date[];
  v_prev public.bank_payouts%ROWTYPE;
  v_row public.bank_payouts%ROWTYPE;
  v_card numeric;
  v_day_amounts jsonb;
  v_n integer;
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['money.manage']);
  SELECT array_agg(DISTINCT d ORDER BY d) INTO v_days FROM unnest(p_days) AS t(d) WHERE d IS NOT NULL;
  IF v_days IS NULL OR cardinality(v_days) > 62 THEN
    RAISE EXCEPTION 'Pick from 1 to 62 days the payout covers' USING ERRCODE = 'ST175';
  END IF;
  IF p_received IS NULL OR p_received < 0 OR p_received <> round(p_received, 2) THEN
    RAISE EXCEPTION 'The amount received must be 0 or more with at most two decimals' USING ERRCODE = 'ST175';
  END IF;
  PERFORM public.bank_lock(v_store);
  v_state := public.bank_expected(v_store);
  IF NOT (v_state ->> 'started')::boolean THEN
    RAISE EXCEPTION 'The bank is not started yet' USING ERRCODE = 'ST173';
  END IF;
  IF p_client_key IS NOT NULL THEN
    SELECT p.* INTO v_prev FROM public.bank_payouts p WHERE p.store_id = v_store AND p.client_key = p_client_key;
    IF FOUND THEN
      IF v_prev.days <> v_days OR v_prev.received_amount <> p_received THEN
        RAISE EXCEPTION 'This request key was used for another payout' USING ERRCODE = 'ST175';
      END IF;
      RETURN to_jsonb(v_prev) || jsonb_build_object('replayed', true);
    END IF;
  END IF;
  -- Every day must be a listed card day with card money still in transit; the payout takes what is left of each.
  SELECT count(*), COALESCE(sum((d ->> 'remaining')::numeric), 0),
    jsonb_object_agg(d ->> 'day', (d ->> 'remaining')::numeric)
    INTO v_n, v_card, v_day_amounts
  FROM jsonb_array_elements(v_state -> 'card_days') d
  WHERE (d ->> 'day')::date = ANY (v_days) AND NOT (d ->> 'paid')::boolean;
  IF v_n <> cardinality(v_days) THEN
    RAISE EXCEPTION 'Each day must be a card day of this bank that is not received yet' USING ERRCODE = 'ST175';
  END IF;
  IF p_received > v_card THEN
    RAISE EXCEPTION 'More than the days'' card total % arrived: it is not only this card money', v_card
      USING ERRCODE = 'ST175';
  END IF;
  INSERT INTO public.bank_payouts (store_id, kind, days, day_amounts, card_amount, received_amount, commission,
    actor_id, client_key)
  VALUES (v_store, 'payout', v_days, v_day_amounts, v_card, p_received, v_card - p_received, p_session_user,
    p_client_key)
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;
COMMENT ON FUNCTION public.record_bank_payout(date[], numeric, uuid, uuid) IS 'perm:money.manage';

-- start_bank: source 20261216120300_s8_bank_functions.sql.
CREATE OR REPLACE FUNCTION public.start_bank(p_balance numeric, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_row public.bank_checks%ROWTYPE;
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['money.manage']);
  IF p_balance IS NULL OR p_balance < 0 OR p_balance <> round(p_balance, 2) OR p_balance > 999999999999 THEN
    RAISE EXCEPTION 'The starting balance must be 0 or more with at most two decimals' USING ERRCODE = 'ST173';
  END IF;
  PERFORM public.bank_lock(v_store);
  IF EXISTS (SELECT 1 FROM public.bank_checks c WHERE c.store_id = v_store) THEN
    RAISE EXCEPTION 'The bank is already started' USING ERRCODE = 'ST173';
  END IF;
  INSERT INTO public.bank_checks (store_id, kind, actual_balance, expected_balance, difference, totals, actor_id)
  VALUES (v_store, 'start', p_balance, p_balance, 0, public.bank_totals(v_store), p_session_user)
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;
COMMENT ON FUNCTION public.start_bank(numeric, uuid) IS 'perm:money.manage';

-- reverse_bank_movement: source 20261216120300_s8_bank_functions.sql.
CREATE OR REPLACE FUNCTION public.reverse_bank_movement(p_id uuid, p_reason text, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_orig public.bank_movements%ROWTYPE;
  v_row public.bank_movements%ROWTYPE;
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['money.out']);
  PERFORM public.assert_row_in_store('bank_movements', p_id);
  IF COALESCE(trim(p_reason), '') = '' OR char_length(p_reason) > 500 THEN
    RAISE EXCEPTION 'A reversal needs a reason of at most 500 characters' USING ERRCODE = 'ST172';
  END IF;
  PERFORM public.bank_lock(v_store);
  SELECT m.* INTO v_orig FROM public.bank_movements m WHERE m.id = p_id AND m.store_id = v_store;
  IF NOT FOUND OR v_orig.kind = 'reversal'
     OR EXISTS (SELECT 1 FROM public.bank_movements r WHERE r.reverses_id = p_id) THEN
    RAISE EXCEPTION 'This movement cannot be reversed' USING ERRCODE = 'ST172';
  END IF;
  INSERT INTO public.bank_movements (store_id, kind, amount, reason, reverses_id, actor_id)
  VALUES (v_store, 'reversal', v_orig.amount, trim(p_reason), p_id, p_session_user)
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;
COMMENT ON FUNCTION public.reverse_bank_movement(uuid, text, uuid) IS 'perm:money.out';

-- reverse_bank_payout: source 20261216120300_s8_bank_functions.sql.
CREATE OR REPLACE FUNCTION public.reverse_bank_payout(p_id uuid, p_reason text, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_orig public.bank_payouts%ROWTYPE;
  v_row public.bank_payouts%ROWTYPE;
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['money.out']);
  PERFORM public.assert_row_in_store('bank_payouts', p_id);
  IF COALESCE(trim(p_reason), '') = '' OR char_length(p_reason) > 500 THEN
    RAISE EXCEPTION 'Undoing a payout needs a reason of at most 500 characters' USING ERRCODE = 'ST172';
  END IF;
  PERFORM public.bank_lock(v_store);
  SELECT p.* INTO v_orig FROM public.bank_payouts p WHERE p.id = p_id AND p.store_id = v_store;
  IF NOT FOUND OR v_orig.kind = 'reversal'
     OR EXISTS (SELECT 1 FROM public.bank_payouts r WHERE r.reverses_id = p_id) THEN
    RAISE EXCEPTION 'This payout cannot be undone' USING ERRCODE = 'ST172';
  END IF;
  INSERT INTO public.bank_payouts (store_id, kind, reason, reverses_id, actor_id)
  VALUES (v_store, 'reversal', trim(p_reason), p_id, p_session_user)
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;
COMMENT ON FUNCTION public.reverse_bank_payout(uuid, text, uuid) IS 'perm:money.out';

-- reverse_expense: source 20261216120400_s8_expense_functions.sql.
CREATE OR REPLACE FUNCTION public.reverse_expense(p_id uuid, p_reason text, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_orig public.expenses%ROWTYPE;
  v_row public.expenses%ROWTYPE;
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['money.out']);
  PERFORM public.assert_row_in_store('expenses', p_id);
  IF COALESCE(trim(p_reason), '') = '' OR char_length(p_reason) > 500 THEN
    RAISE EXCEPTION 'A reversal needs a reason of at most 500 characters' USING ERRCODE = 'ST172';
  END IF;
  SELECT x.* INTO v_orig FROM public.expenses x WHERE x.id = p_id AND x.store_id = v_store;
  IF NOT FOUND OR v_orig.kind <> 'expense' THEN
    RAISE EXCEPTION 'This expense cannot be reversed' USING ERRCODE = 'ST172';
  END IF;
  -- The lock of the money the expense came from, so the expected balance moves in one step.
  IF v_orig.paid_from = 'cash' THEN
    PERFORM public.cash_box_lock(v_store);
  ELSE
    PERFORM public.bank_lock(v_store);
  END IF;
  IF EXISTS (SELECT 1 FROM public.expenses r WHERE r.reverses_id = p_id) THEN
    RAISE EXCEPTION 'This expense is already reversed' USING ERRCODE = 'ST172';
  END IF;
  INSERT INTO public.expenses (store_id, kind, amount, note, reverses_id, actor_id)
  VALUES (v_store, 'reversal', v_orig.amount, trim(p_reason), p_id, p_session_user)
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;
COMMENT ON FUNCTION public.reverse_expense(uuid, text, uuid) IS 'perm:money.out';

-- set_bank_commission: source 20261216120300_s8_bank_functions.sql.
CREATE OR REPLACE FUNCTION public.set_bank_commission(p_pct numeric, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_row public.bank_settings%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_session_user
                 AND u.store_id = public.default_store_id() AND u.role = 'admin') THEN
    RAISE EXCEPTION 'Only the store owner sets the bank commission' USING ERRCODE = 'RB002';
  END IF;
  IF p_pct IS NULL OR p_pct < 0 OR p_pct > 10 OR p_pct <> round(p_pct, 2) THEN
    RAISE EXCEPTION 'The commission rate must be from 0 to 10 with at most two decimals' USING ERRCODE = 'ST177';
  END IF;
  INSERT INTO public.bank_settings (store_id, commission_pct, updated_by, updated_at)
  VALUES (v_store, p_pct, p_session_user, now())
  ON CONFLICT (store_id) DO UPDATE
    SET commission_pct = EXCLUDED.commission_pct, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;
COMMENT ON FUNCTION public.set_bank_commission(numeric, uuid) IS 'perm:OWNER';

-- record_expense: source 20261216120400_s8_expense_functions.sql.
CREATE OR REPLACE FUNCTION public.record_expense(p_category text, p_amount numeric, p_paid_from text, p_spent_on date, p_note text, p_person_id uuid, p_client_key uuid, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_role text;
  v_today date := public.money_day(now());
  v_prev public.expenses%ROWTYPE;
  v_row public.expenses%ROWTYPE;
BEGIN
  v_role := public.require_permission(p_session_user, ARRAY['counter.manage', 'money.out']);
  -- A resend of a recorded expense returns it before the day checks, so a seller's retry after midnight still gets
  -- the first answer. The same check runs again under the lock below for two sends at once.
  IF p_client_key IS NOT NULL THEN
    SELECT x.* INTO v_prev FROM public.expenses x WHERE x.store_id = v_store AND x.client_key = p_client_key;
    IF FOUND AND v_prev.kind = 'expense' AND v_prev.category = p_category AND v_prev.amount = p_amount
       AND v_prev.paid_from = p_paid_from AND v_prev.spent_on = p_spent_on AND v_prev.note = trim(p_note)
       AND v_prev.person_id IS NOT DISTINCT FROM p_person_id THEN
      RETURN to_jsonb(v_prev) || jsonb_build_object('replayed', true);
    END IF;
  END IF;
  IF p_category IS NULL
     OR p_category NOT IN ('rent', 'utilities', 'salary', 'transport', 'marketing', 'packaging', 'tax', 'other') THEN
    RAISE EXCEPTION 'Unknown expense category %', p_category USING ERRCODE = 'ST171';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) OR p_amount > 9999999999 THEN
    RAISE EXCEPTION 'An amount must be above 0 with at most two decimals' USING ERRCODE = 'ST171';
  END IF;
  IF p_paid_from IS NULL OR p_paid_from NOT IN ('cash', 'bank') THEN
    RAISE EXCEPTION 'An expense is paid from cash or from the bank' USING ERRCODE = 'ST171';
  END IF;
  IF p_spent_on IS NULL OR p_spent_on > v_today OR p_spent_on < v_today - 366 THEN
    RAISE EXCEPTION 'The day must be today or within the last year' USING ERRCODE = 'ST171';
  END IF;
  IF COALESCE(trim(p_note), '') = '' OR char_length(p_note) > 500 THEN
    RAISE EXCEPTION 'An expense needs a note of at most 500 characters' USING ERRCODE = 'ST171';
  END IF;
  IF NOT public.has_permission(p_session_user, 'money.out') AND (p_paid_from <> 'cash' OR p_spent_on <> v_today) THEN
    RAISE EXCEPTION 'A seller records only a cash expense paid today' USING ERRCODE = 'ST170';
  END IF;
  IF p_paid_from = 'cash' THEN
    IF p_person_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.users u WHERE u.id = p_person_id AND u.store_id = v_store) THEN
      RAISE EXCEPTION 'Name the person who paid from the till' USING ERRCODE = 'ST171';
    END IF;
    PERFORM public.cash_box_lock(v_store);
    IF NOT (public.cash_box_expected(v_store) ->> 'started')::boolean THEN
      RAISE EXCEPTION 'The cash box is not started yet' USING ERRCODE = 'ST121';
    END IF;
  ELSE
    IF p_person_id IS NOT NULL THEN
      RAISE EXCEPTION 'A bank expense names no till person' USING ERRCODE = 'ST171';
    END IF;
    PERFORM public.bank_lock(v_store);
    IF NOT EXISTS (SELECT 1 FROM public.bank_checks c WHERE c.store_id = v_store) THEN
      RAISE EXCEPTION 'The bank is not started yet' USING ERRCODE = 'ST173';
    END IF;
  END IF;
  IF p_client_key IS NOT NULL THEN
    SELECT x.* INTO v_prev FROM public.expenses x WHERE x.store_id = v_store AND x.client_key = p_client_key;
    IF FOUND THEN
      IF v_prev.kind <> 'expense' OR v_prev.category <> p_category OR v_prev.amount <> p_amount
         OR v_prev.paid_from <> p_paid_from OR v_prev.spent_on <> p_spent_on OR v_prev.note <> trim(p_note)
         OR v_prev.person_id IS DISTINCT FROM p_person_id THEN
        RAISE EXCEPTION 'This request key was used for another expense' USING ERRCODE = 'ST171';
      END IF;
      RETURN to_jsonb(v_prev) || jsonb_build_object('replayed', true);
    END IF;
  END IF;
  INSERT INTO public.expenses (store_id, kind, category, amount, paid_from, spent_on, note, person_id, actor_id,
    client_key)
  VALUES (v_store, 'expense', p_category, p_amount, p_paid_from, p_spent_on, trim(p_note), p_person_id,
    p_session_user, p_client_key)
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;
COMMENT ON FUNCTION public.record_expense(text, numeric, text, date, text, uuid, uuid, uuid) IS 'perm:counter.manage|money.out';
