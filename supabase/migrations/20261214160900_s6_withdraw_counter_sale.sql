-- S6 till payments (rules §2, roles design note §3): the seller who rang a sale up may withdraw it while it waits for
-- the owner's approval. withdraw_counter_sale locks the sale, checks it is still waiting for approval and is the
-- caller's own, then voids it with the reason "withdrawn by the seller" (void_counter_sale), so a withdrawal and an
-- approval at the same moment cannot both happen. ST016: not found or another cashier's; ST025: no longer waiting.
-- New function only: the same on an empty database and on one with rows.
CREATE FUNCTION public.withdraw_counter_sale(p_id uuid, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_status text;
  v_reason text;
  v_cashier uuid;
BEGIN
  PERFORM public.assert_row_in_store('counter_sales', p_id);
  SELECT status, needs_owner_reason, cashier_id INTO v_status, v_reason, v_cashier
  FROM public.counter_sales WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR v_cashier IS DISTINCT FROM p_session_user THEN
    RAISE EXCEPTION 'Counter sale not found: %', p_id USING ERRCODE = 'ST016';
  END IF;
  IF v_status <> 'needs_owner' OR v_reason IS DISTINCT FROM 'approval' THEN
    RAISE EXCEPTION 'Counter sale % is no longer waiting for approval', p_id USING ERRCODE = 'ST025';
  END IF;
  RETURN public.void_counter_sale(p_id, 'withdrawn by the seller', p_session_user);
END;
$function$;
REVOKE ALL ON FUNCTION public.withdraw_counter_sale(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.withdraw_counter_sale(uuid, uuid) TO service_role, store_api;
