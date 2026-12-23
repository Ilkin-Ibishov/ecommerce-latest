-- #407 PR 3 (docs/design-notes/bank-commission-407.md §2, §4, §6, §11): owner settings RPCs for payment channels,
-- append-only rate writes & history, store installment default, staff-safe channel list (BR-13, BR-19), and
-- backward-compatible set_bank_commission writing a rate row on the store's first POS terminal.
-- Source for set_bank_commission: 20261221110000_rbac_money_functions.sql.
-- Applies cleanly to an empty database and to one with existing rows (functions only; no rows modified).
-- Rollback: supabase/rollbacks/20261223100000_payment_channels_settings_rpcs.down.sql

CREATE FUNCTION public.list_payment_channels(p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_is_owner boolean;
  v_default_months integer;
  v_active_pos_count integer;
  v_channels jsonb;
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['counter.view', 'orders.view', 'money.view']);

  BEGIN
    PERFORM public.rbac_require_owner(p_session_user);
    v_is_owner := true;
  EXCEPTION WHEN SQLSTATE 'RB002' THEN
    v_is_owner := false;
  END;

  IF v_is_owner THEN
    SELECT bs.installment_default_months INTO v_default_months
    FROM public.bank_settings bs
    WHERE bs.store_id = v_store;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', pc.id,
      'kind', pc.kind,
      'label', pc.label,
      'bank_name', pc.bank_name,
      'term_months', pc.term_months,
      'pos_channel_id', pc.pos_channel_id,
      'refund_returns_commission', pc.refund_returns_commission,
      'markup_pct', pc.markup_pct,
      'active', pc.active,
      'created_at', pc.created_at,
      'rate_set', (r.id IS NOT NULL),
      'current_pct', r.pct,
      'current_fixed_fee', r.fixed_fee,
      'rate_updated_at', r.created_at
    ) ORDER BY (pc.kind <> 'pos'), pc.active DESC, pc.created_at ASC, pc.term_months ASC NULLS FIRST, pc.id ASC), '[]'::jsonb)
    INTO v_channels
    FROM public.payment_channels pc
    LEFT JOIN LATERAL (
      SELECT pcr.id, pcr.pct, pcr.fixed_fee, pcr.created_at
      FROM public.payment_channel_rates pcr
      WHERE pcr.store_id = v_store AND pcr.channel_id = pc.id
      ORDER BY pcr.created_at DESC, pcr.id DESC
      LIMIT 1
    ) r ON true
    WHERE pc.store_id = v_store;

    RETURN jsonb_build_object(
      'owner', true,
      'installment_default_months', v_default_months,
      'channels', v_channels
    );
  END IF;

  -- BR-13 & BR-19 (§11 decision 1): non-owners never see pct, fixed_fee or markup_pct, and see only active channels
  -- that have a rate set (plus the store's sole active POS terminal if no rate is set yet so card sales never stop).
  SELECT count(*)::integer INTO v_active_pos_count
  FROM public.payment_channels pc
  WHERE pc.store_id = v_store AND pc.kind = 'pos' AND pc.active;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', pc.id,
    'kind', pc.kind,
    'label', pc.label,
    'bank_name', pc.bank_name,
    'term_months', pc.term_months,
    'pos_channel_id', pc.pos_channel_id,
    'active', pc.active
  ) ORDER BY (pc.kind <> 'pos'), pc.created_at ASC, pc.term_months ASC NULLS FIRST, pc.id ASC), '[]'::jsonb)
  INTO v_channels
  FROM public.payment_channels pc
  WHERE pc.store_id = v_store
    AND pc.active
    AND (
      EXISTS (
        SELECT 1 FROM public.payment_channel_rates pcr
        WHERE pcr.store_id = v_store AND pcr.channel_id = pc.id
      )
      OR (pc.kind = 'pos' AND v_active_pos_count = 1)
    );

  RETURN jsonb_build_object('owner', false, 'channels', v_channels);
END;
$function$;
REVOKE ALL ON FUNCTION public.list_payment_channels(uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.list_payment_channels(uuid) TO service_role;
COMMENT ON FUNCTION public.list_payment_channels(uuid) IS 'perm:counter.view|orders.view|money.view';

-- Creates either one POS terminal or a multi-term installment plan group (U1) in one atomic transaction.
CREATE FUNCTION public.create_payment_channels(p_payload jsonb, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_kind text;
  v_label text;
  v_bank_name text;
  v_active boolean;
  v_refund_returns boolean;
  v_pos_id uuid;
  v_pos_kind text;
  v_pos_active boolean;
  v_plans jsonb;
  v_item jsonb;
  v_term_num numeric;
  v_term integer;
  v_pct numeric;
  v_fixed numeric;
  v_markup numeric;
  v_ch public.payment_channels%ROWTYPE;
  v_rate public.payment_channel_rates%ROWTYPE;
  v_rate_at timestamptz;
  v_created jsonb := '[]'::jsonb;
BEGIN
  v_store := public.rbac_require_owner(p_session_user);
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Invalid payment channel payload' USING ERRCODE = 'ST208';
  END IF;

  PERFORM public.bank_lock(v_store);

  v_kind := p_payload ->> 'kind';
  v_label := btrim(COALESCE(p_payload ->> 'label', ''));
  v_bank_name := btrim(COALESCE(p_payload ->> 'bank_name', ''));
  v_active := COALESCE((p_payload ->> 'active')::boolean, true);

  IF v_kind NOT IN ('pos', 'installment') THEN
    RAISE EXCEPTION 'Payment channel kind must be pos or installment' USING ERRCODE = 'ST208';
  END IF;
  IF char_length(v_label) NOT BETWEEN 1 AND 80 OR char_length(v_bank_name) NOT BETWEEN 1 AND 80 THEN
    RAISE EXCEPTION 'Label and bank name must be 1 to 80 characters' USING ERRCODE = 'ST208';
  END IF;

  IF v_kind = 'pos' THEN
    IF v_active AND EXISTS (
      SELECT 1 FROM public.payment_channels existing
      WHERE existing.store_id = v_store
        AND existing.kind = 'pos'
        AND existing.active
        AND lower(btrim(existing.label)) = lower(v_label)
    ) THEN
      RAISE EXCEPTION 'An active POS terminal with this name already exists' USING ERRCODE = 'ST208';
    END IF;
    v_refund_returns := COALESCE((p_payload ->> 'refund_returns_commission')::boolean, false);
    IF (p_payload ? 'pct') AND jsonb_typeof(p_payload -> 'pct') <> 'null' THEN
      v_pct := (p_payload ->> 'pct')::numeric;
      IF v_pct < 0 OR v_pct > 10 OR v_pct <> round(v_pct, 2) THEN
        RAISE EXCEPTION 'POS terminal commission rate must be from 0 to 10 with at most two decimals' USING ERRCODE = 'ST177';
      END IF;
      v_fixed := COALESCE((p_payload ->> 'fixed_fee')::numeric, 0);
      IF v_fixed < 0 OR v_fixed > 100 OR v_fixed <> round(v_fixed, 2) THEN
        RAISE EXCEPTION 'Fixed fee must be from 0 to 100 with at most two decimals' USING ERRCODE = 'ST177';
      END IF;
    ELSE
      v_pct := NULL;
      v_fixed := COALESCE((p_payload ->> 'fixed_fee')::numeric, 0);
      IF v_fixed <> 0 THEN
        RAISE EXCEPTION 'Fixed fee requires a commission percentage' USING ERRCODE = 'ST177';
      END IF;
    END IF;

    INSERT INTO public.payment_channels (
      store_id, kind, label, bank_name, refund_returns_commission, markup_pct, active, created_by
    ) VALUES (
      v_store, 'pos', v_label, v_bank_name, v_refund_returns, 0, v_active, p_session_user
    ) RETURNING * INTO v_ch;

    v_rate := NULL;
    IF v_pct IS NOT NULL THEN
      v_rate_at := clock_timestamp();
      INSERT INTO public.payment_channel_rates (store_id, channel_id, pct, fixed_fee, created_by, created_at)
      VALUES (v_store, v_ch.id, v_pct, v_fixed, p_session_user, v_rate_at)
      RETURNING * INTO v_rate;
    END IF;

    v_created := jsonb_build_array(jsonb_build_object(
      'id', v_ch.id, 'kind', v_ch.kind, 'label', v_ch.label, 'bank_name', v_ch.bank_name,
      'term_months', v_ch.term_months, 'pos_channel_id', v_ch.pos_channel_id,
      'refund_returns_commission', v_ch.refund_returns_commission, 'markup_pct', v_ch.markup_pct,
      'active', v_ch.active, 'created_at', v_ch.created_at,
      'rate_set', (v_rate.id IS NOT NULL), 'current_pct', v_rate.pct,
      'current_fixed_fee', v_rate.fixed_fee, 'rate_updated_at', v_rate.created_at
    ));
    RETURN jsonb_build_object('channels', v_created);
  END IF;

  -- Installment plan group (U1): one linked POS terminal, 1..24 term rows created atomically.
  IF NOT (p_payload ? 'pos_channel_id') OR jsonb_typeof(p_payload -> 'pos_channel_id') <> 'string' THEN
    RAISE EXCEPTION 'Installment plan requires a POS terminal' USING ERRCODE = 'ST208';
  END IF;
  v_pos_id := (p_payload ->> 'pos_channel_id')::uuid;
  SELECT c.kind, c.active INTO v_pos_kind, v_pos_active
  FROM public.payment_channels c
  WHERE c.store_id = v_store AND c.id = v_pos_id
  FOR SHARE;
  IF NOT FOUND OR v_pos_kind <> 'pos' THEN
    RAISE EXCEPTION 'Installment plan must link to a POS terminal in this store' USING ERRCODE = 'ST208';
  END IF;
  IF v_active AND NOT v_pos_active THEN
    RAISE EXCEPTION 'Installment plan cannot be active while its POS terminal is inactive' USING ERRCODE = 'ST208';
  END IF;

  v_plans := p_payload -> 'plans';
  IF v_plans IS NULL OR jsonb_typeof(v_plans) <> 'array' OR jsonb_array_length(v_plans) NOT BETWEEN 1 AND 24 THEN
    RAISE EXCEPTION 'Provide between 1 and 24 installment terms' USING ERRCODE = 'ST208';
  END IF;

  FOR v_item IN SELECT e.value FROM jsonb_array_elements(v_plans) AS e(value) LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'Each installment term must be an object' USING ERRCODE = 'ST208';
    END IF;
    IF NOT (v_item ? 'term_months') OR jsonb_typeof(v_item -> 'term_months') <> 'number' THEN
      RAISE EXCEPTION 'Installment term_months must be an integer from 1 to 36' USING ERRCODE = 'ST208';
    END IF;
    v_term_num := (v_item ->> 'term_months')::numeric;
    IF v_term_num <> trunc(v_term_num) OR v_term_num < 1 OR v_term_num > 36 THEN
      RAISE EXCEPTION 'Installment term_months must be an integer from 1 to 36' USING ERRCODE = 'ST208';
    END IF;
    v_term := v_term_num::integer;

    IF EXISTS (
      SELECT 1 FROM public.payment_channels existing
      WHERE existing.store_id = v_store
        AND existing.pos_channel_id = v_pos_id
        AND lower(btrim(existing.label)) = lower(v_label)
        AND existing.term_months = v_term
    ) THEN
      RAISE EXCEPTION 'Installment plan for this card and term already exists on this terminal' USING ERRCODE = 'ST208';
    END IF;

    v_markup := COALESCE((v_item ->> 'markup_pct')::numeric, 0);
    IF v_markup < 0 OR v_markup > 50 OR v_markup <> round(v_markup, 2) THEN
      RAISE EXCEPTION 'Installment markup must be from 0 to 50 with at most two decimals' USING ERRCODE = 'ST177';
    END IF;

    IF (v_item ? 'pct') AND jsonb_typeof(v_item -> 'pct') <> 'null' THEN
      v_pct := (v_item ->> 'pct')::numeric;
      IF v_pct < 0 OR v_pct > 30 OR v_pct <> round(v_pct, 2) THEN
        RAISE EXCEPTION 'Installment commission rate must be from 0 to 30 with at most two decimals' USING ERRCODE = 'ST177';
      END IF;
      v_fixed := COALESCE((v_item ->> 'fixed_fee')::numeric, 0);
      IF v_fixed < 0 OR v_fixed > 100 OR v_fixed <> round(v_fixed, 2) THEN
        RAISE EXCEPTION 'Fixed fee must be from 0 to 100 with at most two decimals' USING ERRCODE = 'ST177';
      END IF;
    ELSE
      v_pct := NULL;
      v_fixed := COALESCE((v_item ->> 'fixed_fee')::numeric, 0);
      IF v_fixed <> 0 THEN
        RAISE EXCEPTION 'Fixed fee requires a commission percentage' USING ERRCODE = 'ST177';
      END IF;
    END IF;

    INSERT INTO public.payment_channels (
      store_id, kind, label, bank_name, term_months, pos_channel_id,
      refund_returns_commission, markup_pct, active, created_by
    ) VALUES (
      v_store, 'installment', v_label, v_bank_name, v_term, v_pos_id,
      false, v_markup, v_active, p_session_user
    ) RETURNING * INTO v_ch;

    v_rate := NULL;
    IF v_pct IS NOT NULL THEN
      v_rate_at := clock_timestamp();
      INSERT INTO public.payment_channel_rates (store_id, channel_id, pct, fixed_fee, created_by, created_at)
      VALUES (v_store, v_ch.id, v_pct, v_fixed, p_session_user, v_rate_at)
      RETURNING * INTO v_rate;
    END IF;

    v_created := v_created || jsonb_build_array(jsonb_build_object(
      'id', v_ch.id, 'kind', v_ch.kind, 'label', v_ch.label, 'bank_name', v_ch.bank_name,
      'term_months', v_ch.term_months, 'pos_channel_id', v_ch.pos_channel_id,
      'refund_returns_commission', v_ch.refund_returns_commission, 'markup_pct', v_ch.markup_pct,
      'active', v_ch.active, 'created_at', v_ch.created_at,
      'rate_set', (v_rate.id IS NOT NULL), 'current_pct', v_rate.pct,
      'current_fixed_fee', v_rate.fixed_fee, 'rate_updated_at', v_rate.created_at
    ));
  END LOOP;

  RETURN jsonb_build_object('channels', v_created);
END;
$function$;
REVOKE ALL ON FUNCTION public.create_payment_channels(jsonb, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.create_payment_channels(jsonb, uuid) TO service_role;
COMMENT ON FUNCTION public.create_payment_channels(jsonb, uuid) IS 'perm:OWNER';

CREATE FUNCTION public.update_payment_channel(p_channel_id uuid, p_patch jsonb, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_row public.payment_channels%ROWTYPE;
  v_rate public.payment_channel_rates%ROWTYPE;
  v_label text;
  v_bank_name text;
  v_active boolean;
  v_refund_returns boolean;
  v_markup numeric;
  v_deactivated_plans integer := 0;
BEGIN
  v_store := public.rbac_require_owner(p_session_user);
  IF p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION 'Invalid payment channel update payload' USING ERRCODE = 'ST208';
  END IF;

  PERFORM public.bank_lock(v_store);

  SELECT pc.* INTO v_row
  FROM public.payment_channels pc
  WHERE pc.store_id = v_store AND pc.id = p_channel_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment channel not found' USING ERRCODE = 'ST016';
  END IF;

  IF (p_patch ? 'kind') AND (p_patch ->> 'kind') IS DISTINCT FROM v_row.kind THEN
    RAISE EXCEPTION 'Payment channel kind cannot change' USING ERRCODE = 'ST208';
  END IF;
  IF (p_patch ? 'pos_channel_id') AND (p_patch ->> 'pos_channel_id')::uuid IS DISTINCT FROM v_row.pos_channel_id THEN
    RAISE EXCEPTION 'Linked POS terminal cannot change' USING ERRCODE = 'ST208';
  END IF;
  IF (p_patch ? 'term_months') AND (p_patch ->> 'term_months')::integer IS DISTINCT FROM v_row.term_months THEN
    RAISE EXCEPTION 'Installment term cannot change' USING ERRCODE = 'ST208';
  END IF;

  v_label := v_row.label;
  IF p_patch ? 'label' THEN
    IF jsonb_typeof(p_patch -> 'label') <> 'string' THEN
      RAISE EXCEPTION 'Label must be 1 to 80 characters' USING ERRCODE = 'ST208';
    END IF;
    v_label := btrim(p_patch ->> 'label');
    IF char_length(v_label) NOT BETWEEN 1 AND 80 THEN
      RAISE EXCEPTION 'Label must be 1 to 80 characters' USING ERRCODE = 'ST208';
    END IF;
  END IF;

  v_bank_name := v_row.bank_name;
  IF p_patch ? 'bank_name' THEN
    IF jsonb_typeof(p_patch -> 'bank_name') <> 'string' THEN
      RAISE EXCEPTION 'Bank name must be 1 to 80 characters' USING ERRCODE = 'ST208';
    END IF;
    v_bank_name := btrim(p_patch ->> 'bank_name');
    IF char_length(v_bank_name) NOT BETWEEN 1 AND 80 THEN
      RAISE EXCEPTION 'Bank name must be 1 to 80 characters' USING ERRCODE = 'ST208';
    END IF;
  END IF;

  v_active := v_row.active;
  IF p_patch ? 'active' THEN
    IF jsonb_typeof(p_patch -> 'active') <> 'boolean' THEN
      RAISE EXCEPTION 'Active flag must be boolean' USING ERRCODE = 'ST208';
    END IF;
    v_active := (p_patch ->> 'active')::boolean;
  END IF;

  v_refund_returns := v_row.refund_returns_commission;
  IF p_patch ? 'refund_returns_commission' THEN
    IF jsonb_typeof(p_patch -> 'refund_returns_commission') <> 'boolean' THEN
      RAISE EXCEPTION 'refund_returns_commission must be boolean' USING ERRCODE = 'ST208';
    END IF;
    v_refund_returns := (p_patch ->> 'refund_returns_commission')::boolean;
    IF v_row.kind <> 'pos' AND v_refund_returns THEN
      RAISE EXCEPTION 'Only POS terminals carry refund_returns_commission' USING ERRCODE = 'ST208';
    END IF;
  END IF;

  v_markup := v_row.markup_pct;
  IF p_patch ? 'markup_pct' THEN
    IF jsonb_typeof(p_patch -> 'markup_pct') <> 'number' THEN
      RAISE EXCEPTION 'Installment markup must be from 0 to 50 with at most two decimals' USING ERRCODE = 'ST177';
    END IF;
    v_markup := (p_patch ->> 'markup_pct')::numeric;
    IF v_row.kind <> 'installment' AND v_markup <> 0 THEN
      RAISE EXCEPTION 'Only installment plans carry markup_pct' USING ERRCODE = 'ST208';
    END IF;
    IF v_markup < 0 OR v_markup > 50 OR v_markup <> round(v_markup, 2) THEN
      RAISE EXCEPTION 'Installment markup must be from 0 to 50 with at most two decimals' USING ERRCODE = 'ST177';
    END IF;
  END IF;

  IF v_row.kind = 'pos' AND v_active THEN
    IF EXISTS (
      SELECT 1 FROM public.payment_channels existing
      WHERE existing.store_id = v_store
        AND existing.id <> v_row.id
        AND existing.kind = 'pos'
        AND existing.active
        AND lower(btrim(existing.label)) = lower(v_label)
    ) THEN
      RAISE EXCEPTION 'An active POS terminal with this name already exists' USING ERRCODE = 'ST208';
    END IF;
  END IF;

  IF v_row.kind = 'installment' AND lower(btrim(v_label)) <> lower(btrim(v_row.label)) THEN
    IF EXISTS (
      SELECT 1 FROM public.payment_channels existing
      WHERE existing.store_id = v_store
        AND existing.id <> v_row.id
        AND existing.pos_channel_id = v_row.pos_channel_id
        AND lower(btrim(existing.label)) = lower(v_label)
        AND existing.term_months = v_row.term_months
    ) THEN
      RAISE EXCEPTION 'Installment plan for this card and term already exists on this terminal' USING ERRCODE = 'ST208';
    END IF;
  END IF;

  IF v_row.kind = 'pos' AND v_row.active AND NOT v_active THEN
    SELECT count(*)::integer INTO v_deactivated_plans
    FROM public.payment_channels child
    WHERE child.store_id = v_store AND child.pos_channel_id = v_row.id AND child.active;
  END IF;

  UPDATE public.payment_channels pc
  SET label = v_label,
      bank_name = v_bank_name,
      active = v_active,
      refund_returns_commission = v_refund_returns,
      markup_pct = v_markup
  WHERE pc.store_id = v_store AND pc.id = p_channel_id
  RETURNING * INTO v_row;

  SELECT pcr.* INTO v_rate
  FROM public.payment_channel_rates pcr
  WHERE pcr.store_id = v_store AND pcr.channel_id = v_row.id
  ORDER BY pcr.created_at DESC, pcr.id DESC
  LIMIT 1;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'kind', v_row.kind,
    'label', v_row.label,
    'bank_name', v_row.bank_name,
    'term_months', v_row.term_months,
    'pos_channel_id', v_row.pos_channel_id,
    'refund_returns_commission', v_row.refund_returns_commission,
    'markup_pct', v_row.markup_pct,
    'active', v_row.active,
    'created_at', v_row.created_at,
    'rate_set', (v_rate.id IS NOT NULL),
    'current_pct', v_rate.pct,
    'current_fixed_fee', v_rate.fixed_fee,
    'rate_updated_at', v_rate.created_at,
    'deactivated_plans_count', v_deactivated_plans
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.update_payment_channel(uuid, jsonb, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.update_payment_channel(uuid, jsonb, uuid) TO service_role;
COMMENT ON FUNCTION public.update_payment_channel(uuid, jsonb, uuid) IS 'perm:OWNER';

CREATE FUNCTION public.add_payment_channel_rate(
  p_channel_id uuid, p_pct numeric, p_fixed_fee numeric, p_session_user uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_ch public.payment_channels%ROWTYPE;
  v_fixed numeric := COALESCE(p_fixed_fee, 0);
  v_max_pct numeric;
  v_rate public.payment_channel_rates%ROWTYPE;
  v_rate_at timestamptz;
BEGIN
  v_store := public.rbac_require_owner(p_session_user);

  PERFORM public.bank_lock(v_store);

  SELECT pc.* INTO v_ch
  FROM public.payment_channels pc
  WHERE pc.store_id = v_store AND pc.id = p_channel_id
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment channel not found' USING ERRCODE = 'ST016';
  END IF;

  v_max_pct := CASE WHEN v_ch.kind = 'pos' THEN 10 ELSE 30 END;
  IF p_pct IS NULL OR p_pct < 0 OR p_pct > v_max_pct OR p_pct <> round(p_pct, 2) THEN
    RAISE EXCEPTION 'Commission rate must be from 0 to % with at most two decimals', v_max_pct USING ERRCODE = 'ST177';
  END IF;
  IF v_fixed < 0 OR v_fixed > 100 OR v_fixed <> round(v_fixed, 2) THEN
    RAISE EXCEPTION 'Fixed fee must be from 0 to 100 with at most two decimals' USING ERRCODE = 'ST177';
  END IF;

  SELECT GREATEST(
    clock_timestamp(),
    COALESCE(max(r.created_at) + interval '1 microsecond', clock_timestamp())
  )
  INTO v_rate_at
  FROM public.payment_channel_rates r
  WHERE r.store_id = v_store AND r.channel_id = v_ch.id;

  INSERT INTO public.payment_channel_rates (store_id, channel_id, pct, fixed_fee, created_by, created_at)
  VALUES (v_store, v_ch.id, p_pct, v_fixed, p_session_user, v_rate_at)
  RETURNING * INTO v_rate;

  RETURN jsonb_build_object(
    'id', v_rate.id,
    'channel_id', v_rate.channel_id,
    'pct', v_rate.pct,
    'fixed_fee', v_rate.fixed_fee,
    'created_by', v_rate.created_by,
    'created_at', v_rate.created_at
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.add_payment_channel_rate(uuid, numeric, numeric, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.add_payment_channel_rate(uuid, numeric, numeric, uuid) TO service_role;
COMMENT ON FUNCTION public.add_payment_channel_rate(uuid, numeric, numeric, uuid) IS 'perm:OWNER';

CREATE FUNCTION public.payment_channel_rate_history(p_channel_id uuid, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_items jsonb;
BEGIN
  v_store := public.rbac_require_owner(p_session_user);

  IF NOT EXISTS (
    SELECT 1 FROM public.payment_channels pc
    WHERE pc.store_id = v_store AND pc.id = p_channel_id
  ) THEN
    RAISE EXCEPTION 'Payment channel not found' USING ERRCODE = 'ST016';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', h.id,
    'pct', h.pct,
    'fixed_fee', h.fixed_fee,
    'prev_pct', h.prev_pct,
    'prev_fixed_fee', h.prev_fixed_fee,
    'created_by', h.created_by,
    'actor_name', h.actor_name,
    'created_at', h.created_at
  ) ORDER BY h.created_at DESC, h.id DESC), '[]'::jsonb)
  INTO v_items
  FROM (
    SELECT
      r.id,
      r.pct,
      r.fixed_fee,
      lag(r.pct) OVER (ORDER BY r.created_at ASC, r.id ASC) AS prev_pct,
      lag(r.fixed_fee) OVER (ORDER BY r.created_at ASC, r.id ASC) AS prev_fixed_fee,
      r.created_by,
      COALESCE(NULLIF(btrim(u.full_name), ''), u.phone) AS actor_name,
      r.created_at
    FROM public.payment_channel_rates r
    LEFT JOIN public.users u ON u.store_id = r.store_id AND u.id = r.created_by
    WHERE r.store_id = v_store AND r.channel_id = p_channel_id
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT 100
  ) h;

  RETURN jsonb_build_object('channel_id', p_channel_id, 'items', v_items);
END;
$function$;
REVOKE ALL ON FUNCTION public.payment_channel_rate_history(uuid, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.payment_channel_rate_history(uuid, uuid) TO service_role;
COMMENT ON FUNCTION public.payment_channel_rate_history(uuid, uuid) IS 'perm:OWNER';

CREATE FUNCTION public.set_installment_default(p_months integer, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_row public.bank_settings%ROWTYPE;
BEGIN
  v_store := public.rbac_require_owner(p_session_user);
  IF p_months IS NOT NULL AND (p_months < 1 OR p_months > 36) THEN
    RAISE EXCEPTION 'Default installment limit must be null or from 1 to 36 months' USING ERRCODE = 'ST208';
  END IF;

  PERFORM public.bank_lock(v_store);

  INSERT INTO public.bank_settings (store_id, commission_pct, installment_default_months, updated_by, updated_at)
  VALUES (v_store, 0, p_months, p_session_user, now())
  ON CONFLICT (store_id) DO UPDATE
    SET installment_default_months = EXCLUDED.installment_default_months,
        updated_by = EXCLUDED.updated_by,
        updated_at = EXCLUDED.updated_at
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'installment_default_months', v_row.installment_default_months,
    'updated_at', v_row.updated_at
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.set_installment_default(integer, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.set_installment_default(integer, uuid) TO service_role;
COMMENT ON FUNCTION public.set_installment_default(integer, uuid) IS 'perm:OWNER';

-- Legacy compatibility (§6): PUT /admin/bank/settings keeps working for one release by also appending a rate row
-- onto the store's first (migrated) POS terminal, preserving its current fixed_fee.
-- Source: 20261221110000_rbac_money_functions.sql.
CREATE OR REPLACE FUNCTION public.set_bank_commission(p_pct numeric, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_row public.bank_settings%ROWTYPE;
  v_pos_id uuid;
  v_fixed numeric(12,2);
  v_rate_at timestamptz;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_session_user
                 AND u.store_id = public.default_store_id() AND u.role = 'admin') THEN
    RAISE EXCEPTION 'Only the store owner sets the bank commission' USING ERRCODE = 'RB002';
  END IF;
  IF p_pct IS NULL OR p_pct < 0 OR p_pct > 10 OR p_pct <> round(p_pct, 2) THEN
    RAISE EXCEPTION 'The commission rate must be from 0 to 10 with at most two decimals' USING ERRCODE = 'ST177';
  END IF;

  PERFORM public.bank_lock(v_store);

  INSERT INTO public.bank_settings (store_id, commission_pct, updated_by, updated_at)
  VALUES (v_store, p_pct, p_session_user, now())
  ON CONFLICT (store_id) DO UPDATE
    SET commission_pct = EXCLUDED.commission_pct, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at
  RETURNING * INTO v_row;

  SELECT pc.id INTO v_pos_id
  FROM public.payment_channels pc
  WHERE pc.store_id = v_store AND pc.kind = 'pos'
  ORDER BY pc.created_at ASC, pc.id ASC
  LIMIT 1;

  IF v_pos_id IS NOT NULL THEN
    SELECT r.fixed_fee INTO v_fixed FROM public.payment_channel_rate(v_pos_id) r;
    SELECT GREATEST(
      clock_timestamp(),
      COALESCE(max(r.created_at) + interval '1 microsecond', clock_timestamp())
    )
    INTO v_rate_at
    FROM public.payment_channel_rates r
    WHERE r.store_id = v_store AND r.channel_id = v_pos_id;

    INSERT INTO public.payment_channel_rates (store_id, channel_id, pct, fixed_fee, created_by, created_at)
    VALUES (v_store, v_pos_id, p_pct, COALESCE(v_fixed, 0), p_session_user, v_rate_at);
  END IF;

  RETURN to_jsonb(v_row);
END;
$function$;
COMMENT ON FUNCTION public.set_bank_commission(numeric, uuid) IS 'perm:OWNER';
