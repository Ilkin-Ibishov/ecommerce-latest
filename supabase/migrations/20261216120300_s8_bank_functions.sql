-- S8 money page (spec docs/archive/tasks/s8-money-page.md AC 4-10, rules §6 bank). The bank's functions:
--   money_day(ts): the shop's business day of a moment (Asia/Baku).
--   bank_money_items(store): every card and kartdan karta payment the shop took, with its business day: till sale
--     legs of posted sales (the day sold), courier terminal card on active hand-overs (the day the order was
--     delivered, else the hand-over day), card taken at store pickup (the day handed over), card and kartdan karta
--     given back on posted returns (negative, the day posted), deposits, debt repayments that are not reversed, order transfers that are
--     not voided (kartdan karta). Voided, reversed or reopened money drops out.
--   bank_payout_days(store): per day covered by a payout that is not reversed, the card money it took and its
--     share of the commission.
--   bank_totals(store): the cumulative money in the bank account per kind, signed: received payouts, kartdan karta,
--     transfers in and out, bank expenses (each net of reversals). A check keeps this snapshot; the next expected
--     balance = its real balance + what changed since. A new kind must start from rows that did not exist before.
--   bank_state(user): what the money page's bank block shows (owner only, ST170).
--   start_bank (ST173), set_bank_commission (ST177), record_bank_payout / reverse_bank_payout (ST175, ST172),
--   record_bank_movement / reverse_bank_movement (ST174, ST172), record_bank_check (ST176). Owner only (ST170).
-- Card days count from 5 days before the bank start: older card money is taken as already in the starting balance
-- (the bank pays in 1-3 business days; 5 covers a weekend). Writes take the store's bank lock. New functions only:
-- the same on an empty database and on one with rows.

CREATE FUNCTION public.money_day(p_ts timestamptz)
RETURNS date
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT (p_ts AT TIME ZONE 'Asia/Baku')::date
$function$;
REVOKE ALL ON FUNCTION public.money_day(timestamptz) FROM PUBLIC, anon, authenticated, store_api, service_role;

CREATE FUNCTION public.bank_lock(p_store_id uuid)
RETURNS void
LANGUAGE sql
SET search_path TO ''
AS $function$
  SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('bank:' || p_store_id::text, 0));
$function$;
REVOKE ALL ON FUNCTION public.bank_lock(uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;

-- The caller's role in the request's store; ST170 unless it is one of the roles given.
CREATE FUNCTION public.money_role(p_session_user uuid, p_roles text[])
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
DECLARE
  v_role text;
BEGIN
  SELECT u.role INTO v_role FROM public.users u
  WHERE u.id = p_session_user AND u.store_id = public.default_store_id();
  IF v_role IS NULL OR NOT (v_role = ANY (p_roles)) THEN
    RAISE EXCEPTION 'This role cannot do this with the money page' USING ERRCODE = 'ST170';
  END IF;
  RETURN v_role;
END;
$function$;
REVOKE ALL ON FUNCTION public.money_role(uuid, text[]) FROM PUBLIC, anon, authenticated, store_api, service_role;

CREATE FUNCTION public.bank_money_items(p_store_id uuid)
RETURNS TABLE (source text, method text, business_date date, amount numeric)
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT 'till'::text, p.method, public.money_day(s.sold_at), p.amount
  FROM public.counter_sale_payments p
  JOIN public.counter_sales s ON s.id = p.sale_id
  WHERE p.store_id = p_store_id AND s.status = 'posted' AND p.method IN ('card', 'card_to_card') AND p.amount > 0
  UNION ALL
  SELECT 'courier'::text, 'card'::text,
    public.money_day(COALESCE(public.order_delivered_at(ho.order_id), h.accepted_at)), ho.card_amount
  FROM public.courier_handover_orders ho
  JOIN public.courier_handovers h ON h.id = ho.handover_id
  WHERE ho.store_id = p_store_id AND ho.active AND h.status <> 'reopened' AND ho.method = 'card'
    AND ho.card_amount > 0
  UNION ALL
  SELECT 'deposit'::text, r.method, public.money_day(r.created_at), r.amount
  FROM public.reservation_payments r
  WHERE r.store_id = p_store_id AND r.method IN ('card', 'card_to_card')
  UNION ALL
  SELECT 'debt_repayment'::text, e.method, public.money_day(e.created_at), e.amount
  FROM public.counter_debt_entries e
  WHERE e.store_id = p_store_id AND e.kind = 'repayment' AND e.method IN ('card', 'card_to_card')
    AND NOT EXISTS (SELECT 1 FROM public.counter_debt_entries x WHERE x.reverses_entry_id = e.id)
  UNION ALL
  SELECT 'pickup'::text, 'card'::text, public.money_day(pp.created_at), pp.amount
  FROM public.pickup_payments pp
  WHERE pp.store_id = p_store_id AND pp.method = 'card'
  UNION ALL
  -- S11: card and kartdan karta given back on a posted return, negative, on the day it was posted.
  SELECT 'return_refund'::text, rf.method, public.money_day(r.posted_at), -rf.amount
  FROM public.customer_return_refunds rf
  JOIN public.customer_returns r ON r.id = rf.return_id
  WHERE rf.store_id = p_store_id AND r.status = 'posted' AND rf.method IN ('card', 'card_to_card')
  UNION ALL
  SELECT 'order_transfer'::text, 'card_to_card'::text, public.money_day(t.created_at), t.amount
  FROM public.order_transfers t
  WHERE t.store_id = p_store_id AND t.voided_at IS NULL
$function$;
REVOKE ALL ON FUNCTION public.bank_money_items(uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;

-- Each day a payout that is not undone covers: the card money it took for that day and that day's share of the
-- payout's commission (in proportion to the day's card money).
CREATE FUNCTION public.bank_payout_days(p_store_id uuid)
RETURNS TABLE (business_date date, card_amount numeric, commission numeric, payout_id uuid)
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT d.key::date, d.value::numeric, round(p.commission * d.value::numeric / p.card_amount, 2), p.id
  FROM public.bank_payouts p
  CROSS JOIN LATERAL jsonb_each_text(p.day_amounts) AS d(key, value)
  WHERE p.store_id = p_store_id AND p.kind = 'payout'
    AND NOT EXISTS (SELECT 1 FROM public.bank_payouts r WHERE r.reverses_id = p.id)
$function$;
REVOKE ALL ON FUNCTION public.bank_payout_days(uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;

CREATE FUNCTION public.bank_totals(p_store_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  WITH mv AS (
    -- A reversal counts against the kind of the movement it undoes.
    SELECT COALESCE(o.kind, m.kind) AS kind, CASE WHEN m.kind = 'reversal' THEN -m.amount ELSE m.amount END AS amount
    FROM public.bank_movements m
    LEFT JOIN public.bank_movements o ON o.id = m.reverses_id
    WHERE m.store_id = p_store_id
  )
  SELECT jsonb_build_object(
    'card_payouts', (SELECT COALESCE(sum(p.received_amount), 0) FROM public.bank_payouts p
                     WHERE p.store_id = p_store_id AND p.kind = 'payout'
                       AND NOT EXISTS (SELECT 1 FROM public.bank_payouts r WHERE r.reverses_id = p.id)),
    'card_to_card', (SELECT COALESCE(sum(i.amount), 0) FROM public.bank_money_items(p_store_id) i
                     WHERE i.method = 'card_to_card'),
    'transfer_in', (SELECT COALESCE(sum(mv.amount), 0) FROM mv WHERE mv.kind = 'transfer_in'),
    'transfer_out', (SELECT -COALESCE(sum(mv.amount), 0) FROM mv WHERE mv.kind = 'transfer_out'),
    'expense', (SELECT -COALESCE(sum(CASE WHEN x.kind = 'reversal' THEN -x.amount ELSE x.amount END), 0)
                FROM public.expenses x
                LEFT JOIN public.expenses o ON o.id = x.reverses_id
                WHERE x.store_id = p_store_id AND COALESCE(o.paid_from, x.paid_from) = 'bank')
  )
$function$;
REVOKE ALL ON FUNCTION public.bank_totals(uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;

-- The bank's last check (or start), what changed since and the expected balance in the bank now; plus the card
-- days from 5 days before the start with whether each is paid. {started:false} before the start.
CREATE FUNCTION public.bank_expected(p_store_id uuid)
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
  -- is in transit again. Each day's estimate is rounded on its own and the total is their sum.
  SELECT COALESCE(jsonb_agg(jsonb_build_object('day', d.business_date, 'card_total', d.total,
      'by_source', d.by_source, 'received_card', d.received, 'remaining', greatest(d.total - d.received, 0),
      'paid', d.total - d.received <= 0,
      'estimated_commission', CASE WHEN d.total - d.received > 0 THEN round((d.total - d.received) * v_rate / 100, 2) END)
      ORDER BY d.business_date DESC), '[]'::jsonb),
    COALESCE(sum(d.total - d.received) FILTER (WHERE d.total - d.received > 0), 0),
    COALESCE(sum(round((d.total - d.received) * v_rate / 100, 2)) FILTER (WHERE d.total - d.received > 0), 0)
    INTO v_days, v_transit, v_transit_comm
  FROM (
    -- One row per card day, with what it is made of (till, courier, pickup, deposit, debt repayment).
    SELECT g.business_date, sum(g.total) AS total, jsonb_object_agg(g.source, g.total) AS by_source,
      COALESCE((SELECT sum(pd.card_amount) FROM public.bank_payout_days(p_store_id) pd
                WHERE pd.business_date = g.business_date), 0) AS received
    FROM (
      SELECT i.business_date, i.source, sum(i.amount) AS total
      FROM public.bank_money_items(p_store_id) i
      WHERE i.method = 'card' AND i.business_date >= public.money_day(v_start.created_at) - 5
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
REVOKE ALL ON FUNCTION public.bank_expected(uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;

CREATE FUNCTION public.bank_state(p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  PERFORM public.money_role(p_session_user, ARRAY['admin']);
  RETURN public.bank_expected(public.default_store_id());
END;
$function$;
REVOKE ALL ON FUNCTION public.bank_state(uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.bank_state(uuid) TO service_role;

CREATE FUNCTION public.start_bank(p_balance numeric, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_row public.bank_checks%ROWTYPE;
BEGIN
  PERFORM public.money_role(p_session_user, ARRAY['admin']);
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
REVOKE ALL ON FUNCTION public.start_bank(numeric, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.start_bank(numeric, uuid) TO service_role;

CREATE FUNCTION public.set_bank_commission(p_pct numeric, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_row public.bank_settings%ROWTYPE;
BEGIN
  PERFORM public.money_role(p_session_user, ARRAY['admin']);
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
REVOKE ALL ON FUNCTION public.set_bank_commission(numeric, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.set_bank_commission(numeric, uuid) TO service_role;

CREATE FUNCTION public.record_bank_payout(p_days date[], p_received numeric, p_client_key uuid, p_session_user uuid)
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
  PERFORM public.money_role(p_session_user, ARRAY['admin']);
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
REVOKE ALL ON FUNCTION public.record_bank_payout(date[], numeric, uuid, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.record_bank_payout(date[], numeric, uuid, uuid) TO service_role;

CREATE FUNCTION public.reverse_bank_payout(p_id uuid, p_reason text, p_session_user uuid)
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
  PERFORM public.money_role(p_session_user, ARRAY['admin']);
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
REVOKE ALL ON FUNCTION public.reverse_bank_payout(uuid, text, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.reverse_bank_payout(uuid, text, uuid) TO service_role;

CREATE FUNCTION public.record_bank_movement(
  p_kind text, p_amount numeric, p_reason text, p_client_key uuid, p_session_user uuid)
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
  PERFORM public.money_role(p_session_user, ARRAY['admin']);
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
REVOKE ALL ON FUNCTION public.record_bank_movement(text, numeric, text, uuid, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.record_bank_movement(text, numeric, text, uuid, uuid) TO service_role;

CREATE FUNCTION public.reverse_bank_movement(p_id uuid, p_reason text, p_session_user uuid)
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
  PERFORM public.money_role(p_session_user, ARRAY['admin']);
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
REVOKE ALL ON FUNCTION public.reverse_bank_movement(uuid, text, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.reverse_bank_movement(uuid, text, uuid) TO service_role;

CREATE FUNCTION public.record_bank_check(p_actual numeric, p_reason text, p_note text, p_session_user uuid)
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
  PERFORM public.money_role(p_session_user, ARRAY['admin']);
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
REVOKE ALL ON FUNCTION public.record_bank_check(numeric, text, text, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.record_bank_check(numeric, text, text, uuid) TO service_role;
