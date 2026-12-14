-- S8 money page (spec docs/archive/tasks/s8-money-page.md AC 1-3, rules §6 expenses, #279): record and undo expenses.
--   record_expense: owner records any expense (cash or bank, any day up to today in Baku); a seller records only a
--     cash expense paid today. A cash expense names the store user who paid, needs a started cash box (ST121) and
--     takes the cash box lock, so it lowers expected cash at once (cash_box_totals kind `expense`). A bank expense
--     needs a started bank (ST173) and lowers the expected bank balance. Couriers record nothing (ST170). A resent
--     request with the same client key returns the first row (a different payload with that key: ST171).
--   reverse_expense: owner only, once per expense, with a reason (ST172); a reversal of a cash expense puts the cash
--     back into expected cash, of a bank expense into the expected bank balance.
-- Invalid input: ST171. New functions only: the same on an empty database and on one with rows.

CREATE FUNCTION public.record_expense(
  p_category text, p_amount numeric, p_paid_from text, p_spent_on date, p_note text, p_person_id uuid,
  p_client_key uuid, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_role text;
  v_today date := public.money_day(now());
  v_prev public.expenses%ROWTYPE;
  v_row public.expenses%ROWTYPE;
BEGIN
  v_role := public.money_role(p_session_user, ARRAY['admin', 'staff']);
  -- A resend of a recorded expense returns it before the day checks, so a seller's retry after midnight still gets
  -- the first answer. The same check runs again under the lock below for two sends at once.
  IF p_client_key IS NOT NULL THEN
    SELECT x.* INTO v_prev FROM public.expenses x WHERE x.store_id = v_store AND x.client_key = p_client_key;
    IF FOUND AND v_prev.kind = 'expense' AND v_prev.category = p_category AND v_prev.amount = p_amount
       AND v_prev.paid_from = p_paid_from AND v_prev.spent_on = p_spent_on AND v_prev.note = trim(p_note)
       AND v_prev.person_id IS NOT DISTINCT FROM p_person_id THEN
      RETURN to_jsonb(v_prev) || jsonb_build_object('replayed', true);
    END IF;
  END IF;
  IF p_category IS NULL
     OR p_category NOT IN ('rent', 'utilities', 'salary', 'transport', 'marketing', 'packaging', 'tax', 'other') THEN
    RAISE EXCEPTION 'Unknown expense category %', p_category USING ERRCODE = 'ST171';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) OR p_amount > 9999999999 THEN
    RAISE EXCEPTION 'An amount must be above 0 with at most two decimals' USING ERRCODE = 'ST171';
  END IF;
  IF p_paid_from IS NULL OR p_paid_from NOT IN ('cash', 'bank') THEN
    RAISE EXCEPTION 'An expense is paid from cash or from the bank' USING ERRCODE = 'ST171';
  END IF;
  IF p_spent_on IS NULL OR p_spent_on > v_today OR p_spent_on < v_today - 366 THEN
    RAISE EXCEPTION 'The day must be today or within the last year' USING ERRCODE = 'ST171';
  END IF;
  IF COALESCE(trim(p_note), '') = '' OR char_length(p_note) > 500 THEN
    RAISE EXCEPTION 'An expense needs a note of at most 500 characters' USING ERRCODE = 'ST171';
  END IF;
  IF v_role = 'staff' AND (p_paid_from <> 'cash' OR p_spent_on <> v_today) THEN
    RAISE EXCEPTION 'A seller records only a cash expense paid today' USING ERRCODE = 'ST170';
  END IF;
  IF p_paid_from = 'cash' THEN
    IF p_person_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.users u WHERE u.id = p_person_id AND u.store_id = v_store) THEN
      RAISE EXCEPTION 'Name the person who paid from the till' USING ERRCODE = 'ST171';
    END IF;
    PERFORM public.cash_box_lock(v_store);
    IF NOT (public.cash_box_expected(v_store) ->> 'started')::boolean THEN
      RAISE EXCEPTION 'The cash box is not started yet' USING ERRCODE = 'ST121';
    END IF;
  ELSE
    IF p_person_id IS NOT NULL THEN
      RAISE EXCEPTION 'A bank expense names no till person' USING ERRCODE = 'ST171';
    END IF;
    PERFORM public.bank_lock(v_store);
    IF NOT EXISTS (SELECT 1 FROM public.bank_checks c WHERE c.store_id = v_store) THEN
      RAISE EXCEPTION 'The bank is not started yet' USING ERRCODE = 'ST173';
    END IF;
  END IF;
  IF p_client_key IS NOT NULL THEN
    SELECT x.* INTO v_prev FROM public.expenses x WHERE x.store_id = v_store AND x.client_key = p_client_key;
    IF FOUND THEN
      IF v_prev.kind <> 'expense' OR v_prev.category <> p_category OR v_prev.amount <> p_amount
         OR v_prev.paid_from <> p_paid_from OR v_prev.spent_on <> p_spent_on OR v_prev.note <> trim(p_note)
         OR v_prev.person_id IS DISTINCT FROM p_person_id THEN
        RAISE EXCEPTION 'This request key was used for another expense' USING ERRCODE = 'ST171';
      END IF;
      RETURN to_jsonb(v_prev) || jsonb_build_object('replayed', true);
    END IF;
  END IF;
  INSERT INTO public.expenses (store_id, kind, category, amount, paid_from, spent_on, note, person_id, actor_id,
    client_key)
  VALUES (v_store, 'expense', p_category, p_amount, p_paid_from, p_spent_on, trim(p_note), p_person_id,
    p_session_user, p_client_key)
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;
REVOKE ALL ON FUNCTION public.record_expense(text, numeric, text, date, text, uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.record_expense(text, numeric, text, date, text, uuid, uuid, uuid) TO service_role;

CREATE FUNCTION public.reverse_expense(p_id uuid, p_reason text, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_orig public.expenses%ROWTYPE;
  v_row public.expenses%ROWTYPE;
BEGIN
  PERFORM public.money_role(p_session_user, ARRAY['admin']);
  PERFORM public.assert_row_in_store('expenses', p_id);
  IF COALESCE(trim(p_reason), '') = '' OR char_length(p_reason) > 500 THEN
    RAISE EXCEPTION 'A reversal needs a reason of at most 500 characters' USING ERRCODE = 'ST172';
  END IF;
  SELECT x.* INTO v_orig FROM public.expenses x WHERE x.id = p_id AND x.store_id = v_store;
  IF NOT FOUND OR v_orig.kind <> 'expense' THEN
    RAISE EXCEPTION 'This expense cannot be reversed' USING ERRCODE = 'ST172';
  END IF;
  -- The lock of the money the expense came from, so the expected balance moves in one step.
  IF v_orig.paid_from = 'cash' THEN
    PERFORM public.cash_box_lock(v_store);
  ELSE
    PERFORM public.bank_lock(v_store);
  END IF;
  IF EXISTS (SELECT 1 FROM public.expenses r WHERE r.reverses_id = p_id) THEN
    RAISE EXCEPTION 'This expense is already reversed' USING ERRCODE = 'ST172';
  END IF;
  INSERT INTO public.expenses (store_id, kind, amount, note, reverses_id, actor_id)
  VALUES (v_store, 'reversal', v_orig.amount, trim(p_reason), p_id, p_session_user)
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;
REVOKE ALL ON FUNCTION public.reverse_expense(uuid, text, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.reverse_expense(uuid, text, uuid) TO service_role;
