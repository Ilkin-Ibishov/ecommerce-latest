-- Pul audit 2026-12-24 (owner decisions 1 and 2): an expense written for a day that a cash close or a bank check
-- already counted no longer moves the expected till cash or bank balance. That close or check recorded the real
-- money, so taking the expense off again counted it twice (Golden Gifts on test: November and early December bank
-- expenses were taken off a balance entered on 16.12).
-- The expense still counts in the profit for its day (money_summary reads spent_on and is unchanged).
--
-- "Already counted" is fixed per expense when it is recorded: a cash close (or a bank check, the start included)
-- happened at or before the moment the expense was recorded, on a later day than the expense's day. A reversal follows the expense
-- it undoes, so undoing such an expense later does not put money back either. An expense dated the same day as the
-- close still counts, as before. The totals snapshots stored on closes and checks stay as they are: the expected
-- figures add back only the rows recorded since the last close or check, so every period adds up.
-- Existing stores: the open period's expected figure changes only if such an expense exists (on test, Golden Gifts);
-- closes and checks already saved keep their stored figures. An empty database: no rows, nothing changes.
-- Source: cash_box_expected from 20261215150600_s7_cash_box_functions.sql, bank_expected from
-- 20261216120300_s8_bank_functions.sql; only the add-back lines and the backdated_expenses key are new.

-- What to add back to the expense line: signed like the totals' expense line is subtracted (an expense +amount,
-- its reversal -amount), for rows recorded at or after p_since whose expense was already counted when it was recorded.
-- "At or after": rows saved in the same transaction as the close come after its snapshot (the seed data does this).
CREATE FUNCTION public.cash_backdated_expenses(p_store_id uuid, p_since timestamptz)
RETURNS numeric
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT COALESCE(sum(CASE WHEN x.kind = 'reversal' THEN -x.amount ELSE x.amount END), 0)::numeric(12,2)
  FROM public.expenses x
  LEFT JOIN public.expenses o ON o.id = x.reverses_id
  WHERE x.store_id = p_store_id
    AND x.created_at >= p_since
    AND COALESCE(o.paid_from, x.paid_from) = 'cash'
    AND EXISTS (
      SELECT 1 FROM public.cash_closes c
      WHERE c.store_id = p_store_id
        AND c.closed_at <= COALESCE(o.created_at, x.created_at)
        AND public.money_day(c.closed_at) > COALESCE(o.spent_on, x.spent_on))
$function$;
REVOKE ALL ON FUNCTION public.cash_backdated_expenses(uuid, timestamptz) FROM PUBLIC, anon, authenticated, store_api, service_role;

CREATE FUNCTION public.bank_backdated_expenses(p_store_id uuid, p_since timestamptz)
RETURNS numeric
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT COALESCE(sum(CASE WHEN x.kind = 'reversal' THEN -x.amount ELSE x.amount END), 0)::numeric(14,2)
  FROM public.expenses x
  LEFT JOIN public.expenses o ON o.id = x.reverses_id
  WHERE x.store_id = p_store_id
    AND x.created_at >= p_since
    AND COALESCE(o.paid_from, x.paid_from) = 'bank'
    AND EXISTS (
      SELECT 1 FROM public.bank_checks c
      WHERE c.store_id = p_store_id
        AND c.created_at <= COALESCE(o.created_at, x.created_at)
        AND public.money_day(c.created_at) > COALESCE(o.spent_on, x.spent_on))
$function$;
REVOKE ALL ON FUNCTION public.bank_backdated_expenses(uuid, timestamptz) FROM PUBLIC, anon, authenticated, store_api, service_role;

CREATE OR REPLACE FUNCTION public.cash_box_expected(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
DECLARE
  v_last public.cash_closes%ROWTYPE;
  v_now jsonb;
  v_period jsonb := '{}'::jsonb;
  v_sum numeric := 0;
  v_key text;
  v_val text;
  v_delta numeric;
  v_back numeric;
BEGIN
  -- The last row of the chain: the start or close no close follows yet.
  SELECT c.* INTO v_last FROM public.cash_closes c
  WHERE c.store_id = p_store_id
    AND NOT EXISTS (SELECT 1 FROM public.cash_closes n WHERE n.prev_close_id = c.id);
  IF NOT FOUND THEN
    RETURN jsonb_build_object('started', false);
  END IF;
  v_now := public.cash_box_totals(p_store_id);
  v_back := public.cash_backdated_expenses(p_store_id, v_last.closed_at);
  FOR v_key, v_val IN SELECT t.key, t.value FROM jsonb_each_text(v_now) t LOOP
    v_delta := v_val::numeric - COALESCE((v_last.totals ->> v_key)::numeric, 0)
      + CASE WHEN v_key = 'expense' THEN v_back ELSE 0 END;
    v_period := v_period || jsonb_build_object(v_key, v_delta);
    v_sum := v_sum + v_delta;
  END LOOP;
  RETURN jsonb_build_object(
    'started', true,
    'period_close_id', v_last.id,
    'period_kind', v_last.kind,
    'since', v_last.closed_at,
    'opening', v_last.kept_amount,
    'totals', v_now,
    'period', v_period,
    'backdated_expenses', v_back,
    'expected', (v_last.kept_amount + v_sum)::numeric(12,2));
END;
$function$;
REVOKE ALL ON FUNCTION public.cash_box_expected(uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;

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
  v_back numeric;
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
  v_back := public.bank_backdated_expenses(p_store_id, v_last.created_at);
  FOR v_key, v_val IN SELECT t.key, t.value FROM jsonb_each_text(v_now) t LOOP
    v_delta := v_val::numeric - COALESCE((v_last.totals ->> v_key)::numeric, 0)
      + CASE WHEN v_key = 'expense' THEN v_back ELSE 0 END;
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
    'backdated_expenses', v_back,
    'expected_in_bank', (v_last.actual_balance + v_sum)::numeric(14,2),
    'in_transit', v_transit::numeric(14,2),
    'in_transit_commission', v_transit_comm,
    'expected_total', (v_last.actual_balance + v_sum + v_transit - v_transit_comm)::numeric(14,2),
    'card_days', v_days);
END;
$function$;
REVOKE ALL ON FUNCTION public.bank_expected(uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;
