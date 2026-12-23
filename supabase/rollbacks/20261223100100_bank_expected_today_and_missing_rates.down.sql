-- Rollback for 20261223100100_bank_expected_today_and_missing_rates.sql
-- Restores bank_expected from 20261221170300_bank_money_stored_estimates.sql.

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

-- Restores bank_state from 20261221110000_rbac_money_functions.sql.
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
