-- #656 part 2 (owner's delegation 2026-12-24, docs/archive/design-notes/audit-log-reliability.md option B): a money or
-- stock action and its "Kim nə etdi" line are written in one transaction. The API calls run_audited instead of the
-- function itself; if the action fails nothing is written, and if the line cannot be written the action is undone.
-- Only the functions in the list below can be called, each with its own named parameters. Applies the same to an
-- empty database and to one with rows: it adds a function and changes no data.

CREATE FUNCTION public.run_audited(p_fn text, p_params jsonb, p_audit jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  c_allowed CONSTANT text[] := ARRAY[
    -- money (cash box, bank, expenses, courier hand-over)
    'approve_cash_close', 'close_cash_box', 'confirm_courier_handover', 'record_bank_check', 'record_bank_movement',
    'record_bank_payout', 'record_cash_count', 'record_cash_movement', 'record_courier_handover', 'record_expense',
    'reopen_courier_handover', 'reverse_bank_movement', 'reverse_bank_payout', 'reverse_cash_movement',
    'reverse_expense', 'set_bank_commission', 'start_bank', 'start_cash_box', 'write_off_courier_debt',
    -- stock and till
    'post_goods_receipt', 'reverse_goods_receipt', 'post_stocktake',
    'void_counter_sale', 'withdraw_counter_sale', 'post_pending_counter_sale'
  ];
  v_params jsonb := coalesce(p_params, '{}'::jsonb);
  v_ret regtype;
  v_args text := '';
  v_key text;
  v_type regtype;
  v_is_array boolean;
  v_result jsonb;
  v_entity text;
BEGIN
  IF p_fn IS NULL OR NOT (p_fn = ANY (c_allowed)) THEN
    RAISE EXCEPTION 'run_audited: % is not an audited action', coalesce(p_fn, 'null') USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(v_params) <> 'object' OR p_audit IS NULL OR jsonb_typeof(p_audit) <> 'object'
     OR coalesce(p_audit->>'action', '') = '' OR coalesce(p_audit->>'entity', '') = '' THEN
    RAISE EXCEPTION 'run_audited: params must be an object and the audit needs an action and an entity'
      USING ERRCODE = '22023';
  END IF;

  SELECT p.prorettype::regtype INTO v_ret
  FROM pg_catalog.pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname = p_fn;

  FOR v_key IN SELECT k FROM jsonb_object_keys(v_params) AS k ORDER BY k LOOP
    SELECT a.typ::regtype, t.typcategory = 'A'
      INTO v_type, v_is_array
    FROM pg_catalog.pg_proc p
    CROSS JOIN LATERAL unnest(p.proargnames, p.proargtypes::oid[]) AS a(name, typ)
    JOIN pg_catalog.pg_type t ON t.oid = a.typ
    WHERE p.pronamespace = 'public'::regnamespace AND p.proname = p_fn AND a.name = v_key;
    IF v_type IS NULL THEN
      RAISE EXCEPTION 'run_audited: % has no parameter %', p_fn, v_key USING ERRCODE = '42703';
    END IF;
    v_args := v_args || CASE WHEN v_args = '' THEN '' ELSE ', ' END || CASE
      WHEN v_type = 'jsonb'::regtype THEN format('%I => $1->%L', v_key, v_key)
      WHEN v_is_array THEN format(
        '%I => CASE WHEN jsonb_typeof($1->%L) = ''array'' THEN ARRAY(SELECT jsonb_array_elements_text($1->%L))::%s END',
        v_key, v_key, v_key, v_type)
      ELSE format('%I => ($1->>%L)::%s', v_key, v_key, v_type)
    END;
    v_type := NULL;
  END LOOP;

  IF v_ret = 'void'::regtype THEN
    EXECUTE format('SELECT public.%I(%s)', p_fn, v_args) USING v_params;
  ELSE
    EXECUTE format('SELECT to_jsonb(public.%I(%s))', p_fn, v_args) INTO v_result USING v_params;
  END IF;

  -- The line names what the action touched: the id the caller gave, else the id the function returned.
  v_entity := coalesce(nullif(p_audit->>'entity_id', ''),
    CASE WHEN jsonb_typeof(v_result) = 'object' THEN v_result->>'id' END);
  IF v_entity IS NOT NULL AND v_entity !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_entity := NULL;
  END IF;

  INSERT INTO public.audit_log (actor_id, action, entity, entity_id, changes)
  VALUES (nullif(p_audit->>'actor_id', '')::uuid, p_audit->>'action', p_audit->>'entity', v_entity::uuid,
    CASE WHEN jsonb_typeof(p_audit->'details') = 'object' THEN p_audit->'details' ELSE '{}'::jsonb END);

  RETURN v_result;
END
$function$;

REVOKE ALL ON FUNCTION public.run_audited(text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_audited(text, jsonb, jsonb) TO service_role, store_api;
