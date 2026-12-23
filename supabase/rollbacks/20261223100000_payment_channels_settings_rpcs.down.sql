-- Rollback for 20261223100000_payment_channels_settings_rpcs.sql
DROP FUNCTION IF EXISTS public.set_installment_default(integer, uuid);
DROP FUNCTION IF EXISTS public.payment_channel_rate_history(uuid, uuid);
DROP FUNCTION IF EXISTS public.add_payment_channel_rate(uuid, numeric, numeric, uuid);
DROP FUNCTION IF EXISTS public.update_payment_channel(uuid, jsonb, uuid);
DROP FUNCTION IF EXISTS public.create_payment_channels(jsonb, uuid);
DROP FUNCTION IF EXISTS public.list_payment_channels(uuid);

-- Restore set_bank_commission from 20261221110000_rbac_money_functions.sql.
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
