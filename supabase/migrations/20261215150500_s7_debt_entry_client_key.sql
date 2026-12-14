-- S7 (issue #336, design note §4): a debt repayment sent twice records once. counter_debt_entries gets client_key
-- (unique per store, empty on old rows) and record_counter_debt_entry a trailing p_client_key: a call whose key is
-- already recorded returns that entry instead of adding a second one; the same key for a different customer, kind or
-- amount is refused (ST086). The function is dropped and created again because its signature grows; the body is the
-- one from 20261214160500_s6_counter_debt_functions.sql with only the key added. Grants stay: service_role only.
-- The column starts empty: the same on an empty database and on one with rows.
ALTER TABLE public.counter_debt_entries ADD COLUMN client_key uuid;
CREATE UNIQUE INDEX uq_counter_debt_entries_client_key ON public.counter_debt_entries (store_id, client_key);

DROP FUNCTION public.record_counter_debt_entry(uuid, text, numeric, text, text, uuid);

CREATE FUNCTION public.record_counter_debt_entry(
  p_customer_id uuid, p_kind text, p_amount numeric, p_method text, p_reason text, p_session_user uuid,
  p_client_key uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
  v_role text;
  v_balance numeric;
  v_id uuid;
  v_prev public.counter_debt_entries%ROWTYPE;
BEGIN
  PERFORM public.assert_row_in_store('counter_customers', p_customer_id);
  SELECT c.store_id INTO v_store FROM public.counter_customers c WHERE c.id = p_customer_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Till customer not found: %', p_customer_id USING ERRCODE = 'ST085';
  END IF;
  SELECT u.role INTO v_role FROM public.users u WHERE u.id = p_session_user AND u.store_id = v_store;
  IF v_role IS NULL OR v_role NOT IN ('admin', 'staff') THEN
    RAISE EXCEPTION 'Only the owner or a seller records debt payments' USING ERRCODE = 'ST089';
  END IF;
  IF p_kind = 'write_off' AND v_role <> 'admin' THEN
    RAISE EXCEPTION 'Only the owner writes debt off' USING ERRCODE = 'ST089';
  END IF;
  IF p_kind = 'write_off' AND COALESCE(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'A write-off needs a reason' USING ERRCODE = 'ST090';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) THEN
    RAISE EXCEPTION 'An amount must be above 0 with at most two decimals' USING ERRCODE = 'ST086';
  END IF;
  PERFORM public.counter_debt_lock(v_store);
  -- The same tap sent twice (a lost reply, a retry) records one entry: the second call returns the first one.
  IF p_client_key IS NOT NULL THEN
    SELECT e.* INTO v_prev FROM public.counter_debt_entries e WHERE e.store_id = v_store AND e.client_key = p_client_key;
    IF FOUND THEN
      IF v_prev.customer_id <> p_customer_id OR v_prev.kind <> p_kind OR v_prev.amount <> p_amount
         OR v_prev.method IS DISTINCT FROM (CASE WHEN p_kind = 'repayment' THEN p_method END) THEN
        RAISE EXCEPTION 'This request key was used for another entry' USING ERRCODE = 'ST086';
      END IF;
      RETURN (SELECT to_jsonb(d) || jsonb_build_object('entry_id', v_prev.id, 'replayed', true)
              FROM public.counter_customer_debts(v_store, p_customer_id) d);
    END IF;
  END IF;
  SELECT d.balance INTO v_balance FROM public.counter_customer_debts(v_store, p_customer_id) d;
  IF p_amount > COALESCE(v_balance, 0) THEN
    RAISE EXCEPTION 'The amount % is more than the balance %', p_amount, COALESCE(v_balance, 0) USING ERRCODE = 'ST086';
  END IF;
  INSERT INTO public.counter_debt_entries (store_id, customer_id, kind, amount, method, reason, actor_id, client_key)
  VALUES (v_store, p_customer_id, p_kind, p_amount,
          CASE WHEN p_kind = 'repayment' THEN p_method END,
          NULLIF(trim(p_reason), ''),
          p_session_user, p_client_key)
  RETURNING id INTO v_id;
  RETURN (SELECT to_jsonb(d) || jsonb_build_object('entry_id', v_id)
          FROM public.counter_customer_debts(v_store, p_customer_id) d);
END;
$function$;
REVOKE ALL ON FUNCTION public.record_counter_debt_entry(uuid, text, numeric, text, text, uuid, uuid)
  FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.record_counter_debt_entry(uuid, text, numeric, text, text, uuid, uuid) TO service_role;
