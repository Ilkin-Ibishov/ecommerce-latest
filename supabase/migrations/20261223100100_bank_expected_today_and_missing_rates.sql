-- #407 PR 3 (docs/design-notes/bank-commission-407.md §6, §7, BR-19): extend bank_expected(store) with
-- channels_missing_rate (active POS terminals and installment plans without any rate row),
-- installment_default_months, and today_bank (today's Asia/Baku card/installment gross, stored commission estimate,
-- expected net, card_to_card, and per-channel summary) for the "Bu gün" (Today) queue — returned whether or not the
-- bank balance tracker has been started.
-- Source: 20261221170300_bank_money_stored_estimates.sql.
-- Applies cleanly to an empty database and to one with existing rows (function replace only; preserves grants).
-- Rollback: supabase/rollbacks/20261223100100_bank_expected_today_and_missing_rates.down.sql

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
  v_installment_default integer;
  v_missing_rate jsonb;
  v_today date := public.money_day(now());
  v_today_bank jsonb;
  v_today_by_channel jsonb;
  v_days jsonb;
  v_transit numeric;
  v_transit_comm numeric;
BEGIN
  SELECT c.* INTO v_start FROM public.bank_checks c WHERE c.store_id = p_store_id AND c.kind = 'start';
  SELECT s.commission_pct, s.installment_default_months
  INTO v_rate, v_installment_default
  FROM public.bank_settings s
  WHERE s.store_id = p_store_id;
  v_rate := COALESCE(v_rate, 0);

  -- BR-19: active channels with no rate row belong in the owner's Today queue (0 % is a rate row, not missing).
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', pc.id,
    'kind', pc.kind,
    'label', pc.label,
    'bank_name', pc.bank_name,
    'term_months', pc.term_months
  ) ORDER BY (pc.kind <> 'pos'), pc.created_at ASC, pc.term_months ASC NULLS FIRST, pc.id ASC), '[]'::jsonb)
  INTO v_missing_rate
  FROM public.payment_channels pc
  WHERE pc.store_id = p_store_id
    AND pc.active
    AND NOT EXISTS (
      SELECT 1 FROM public.payment_channel_rates r
      WHERE r.store_id = p_store_id AND r.channel_id = pc.id
    );

  -- Today's expected bank summary (Asia/Baku) from stored payment estimates (legacy fallback only for channel_id NULL).
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'channel_id', ch.channel_id,
    'label', ch.label,
    'bank_name', ch.bank_name,
    'kind', ch.kind,
    'term_months', ch.term_months,
    'gross', ch.gross::numeric(14,2),
    'estimated_commission', CASE WHEN ch.has_missing_rate THEN NULL ELSE ch.est_comm::numeric(14,2) END,
    'expected_net', CASE WHEN ch.has_missing_rate THEN NULL ELSE round(ch.gross - ch.est_comm, 2)::numeric(14,2) END,
    'has_missing_rate', ch.has_missing_rate
  ) ORDER BY ch.gross DESC, ch.label ASC NULLS LAST), '[]'::jsonb)
  INTO v_today_by_channel
  FROM (
    SELECT
      i.channel_id,
      pc.label,
      pc.bank_name,
      pc.kind,
      pc.term_months,
      COALESCE(sum(i.amount), 0) AS gross,
      COALESCE(bool_or(i.channel_id IS NOT NULL AND i.commission_est IS NULL AND i.source <> 'return_refund'), false) AS has_missing_rate,
      COALESCE(sum(CASE
        WHEN i.channel_id IS NOT NULL THEN i.commission_est
        WHEN i.source <> 'return_refund' THEN round(i.amount * v_rate / 100, 2)
        ELSE 0
      END), 0) AS est_comm
    FROM public.bank_money_items(p_store_id) i
    LEFT JOIN public.payment_channels pc ON pc.store_id = p_store_id AND pc.id = i.channel_id
    WHERE i.business_date = v_today AND i.method IN ('card', 'installment')
    GROUP BY i.channel_id, pc.label, pc.bank_name, pc.kind, pc.term_months
  ) ch;

  SELECT jsonb_build_object(
    'day', v_today,
    'card_gross', t.card_gross::numeric(14,2),
    'known_commission', t.known_comm::numeric(14,2),
    'estimated_commission', CASE WHEN t.has_missing_rate THEN NULL ELSE t.known_comm::numeric(14,2) END,
    'expected_net', CASE WHEN t.has_missing_rate THEN NULL ELSE round(t.card_gross - t.known_comm, 2)::numeric(14,2) END,
    'card_to_card', t.card_to_card::numeric(14,2),
    'total_expected', CASE WHEN t.has_missing_rate THEN NULL ELSE round(t.card_gross - t.known_comm + t.card_to_card, 2)::numeric(14,2) END,
    'has_missing_rate', t.has_missing_rate,
    'by_channel', v_today_by_channel
  )
  INTO v_today_bank
  FROM (
    SELECT
      COALESCE(sum(i.amount) FILTER (WHERE i.method IN ('card', 'installment')), 0) AS card_gross,
      COALESCE(sum(i.amount) FILTER (WHERE i.method = 'card_to_card'), 0) AS card_to_card,
      COALESCE(bool_or(i.channel_id IS NOT NULL AND i.commission_est IS NULL AND i.source <> 'return_refund')
        FILTER (WHERE i.method IN ('card', 'installment')), false) AS has_missing_rate,
      COALESCE(sum(CASE
        WHEN i.channel_id IS NOT NULL THEN i.commission_est
        WHEN i.source <> 'return_refund' THEN round(i.amount * v_rate / 100, 2)
        ELSE 0
      END) FILTER (WHERE i.method IN ('card', 'installment')), 0) AS known_comm
    FROM public.bank_money_items(p_store_id) i
    WHERE i.business_date = v_today
  ) t;

  IF v_start.id IS NULL THEN
    RETURN jsonb_build_object(
      'started', false,
      'commission_pct', v_rate,
      'installment_default_months', v_installment_default,
      'channels_missing_rate', v_missing_rate,
      'today_bank', v_today_bank
    );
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
    'installment_default_months', v_installment_default,
    'channels_missing_rate', v_missing_rate,
    'today_bank', v_today_bank,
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

-- BR-13 & BR-19: bank_state requires money.view, but channels_missing_rate, installment_default_months, and
-- today_bank (which breaks down per-channel gross & estimated_commission) are owner-only.
-- Source: 20261221110000_rbac_money_functions.sql.
CREATE OR REPLACE FUNCTION public.bank_state(p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_res jsonb;
  v_is_owner boolean;
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['money.view']);
  v_res := public.bank_expected(public.default_store_id());
  BEGIN
    PERFORM public.rbac_require_owner(p_session_user);
    v_is_owner := true;
  EXCEPTION WHEN SQLSTATE 'RB002' THEN
    v_is_owner := false;
  END;
  IF NOT v_is_owner THEN
    RETURN v_res - 'channels_missing_rate' - 'installment_default_months' - 'today_bank';
  END IF;
  RETURN v_res;
END;
$function$;
COMMENT ON FUNCTION public.bank_state(uuid) IS 'perm:money.view';
