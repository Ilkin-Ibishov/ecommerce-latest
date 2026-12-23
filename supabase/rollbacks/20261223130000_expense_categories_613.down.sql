-- Rollback of 20261223130000_expense_categories_613.sql. Fails while any expense uses office, salary_advance or
-- courier: reverse those rows first. Treat the migration as forward-only once a new category is in use.
ALTER TABLE public.expenses DROP CONSTRAINT expenses_category_check;
ALTER TABLE public.expenses ADD CONSTRAINT expenses_category_check CHECK (category IN (
  'rent', 'utilities', 'salary', 'transport', 'marketing', 'packaging', 'tax', 'other'));
-- record_expense as in 20261221110000_rbac_money_functions.sql.
CREATE OR REPLACE FUNCTION public.record_expense(p_category text, p_amount numeric, p_paid_from text, p_spent_on date, p_note text, p_person_id uuid, p_client_key uuid, p_session_user uuid)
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
  v_role := public.require_permission(p_session_user, ARRAY['counter.manage', 'money.out']);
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
  IF NOT public.has_permission(p_session_user, 'money.out') AND (p_paid_from <> 'cash' OR p_spent_on <> v_today) THEN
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
COMMENT ON FUNCTION public.record_expense(text, numeric, text, date, text, uuid, uuid, uuid) IS 'perm:counter.manage|money.out';
