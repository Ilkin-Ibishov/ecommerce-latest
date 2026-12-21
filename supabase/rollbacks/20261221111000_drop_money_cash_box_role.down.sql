-- Rollback of 20261221111000_drop_money_cash_box_role.sql (#539 F3). Plain SQL, not applied by any tool: re-creates both helpers as defined in
-- 20261216120300_s8_bank_functions.sql and 20261215150600_s7_cash_box_functions.sql, with their grants.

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

-- The caller's role in the request's store; ST120 unless it is one of the roles given.
CREATE FUNCTION public.cash_box_role(p_session_user uuid, p_roles text[])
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
    RAISE EXCEPTION 'This role cannot do this with the cash box' USING ERRCODE = 'ST120';
  END IF;
  RETURN v_role;
END;
$function$;
REVOKE ALL ON FUNCTION public.cash_box_role(uuid, text[]) FROM PUBLIC, anon, authenticated, store_api, service_role;
