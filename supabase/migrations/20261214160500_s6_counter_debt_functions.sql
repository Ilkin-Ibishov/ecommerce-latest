-- S6 till payments (design note §3, rules §5): debt figures, computed when a page opens (no job runs).
--   counter_customer_debts(p_store_id, p_customer_id): per till customer of the store (all, or one) the debt of posted
--     sales (debt legs, dated by the owner's approval or the posting), what repayments and write-offs paid, the
--     balance, "owed since" (the oldest debt sale not yet covered: payments pay the oldest debt first), the limit
--     that applies (own or store default) and whether the debt is overdue. Held and voided sales count nothing.
--   counter_debt_lock(p_store_id): the store's debt lock. Every step that changes a balance takes it after its other
--     locks (design note §2 lock order), so two people cannot both pass a limit with the same headroom.
--   record_counter_debt_entry: a repayment (owner or seller) or a write-off (owner only, with a reason); neither may
--     take the balance below 0 (ST086). ST085: unknown customer; ST089: a seller writing debt off; ST090: a
--     write-off without a reason.
--   reverse_counter_debt_entry: the owner undoes one repayment or write-off typed by mistake (audit M1), with a
--     reason. The amount goes back on the balance. ST089: not the owner; ST090: no reason; ST092: the entry is not
--     this store's, is itself a reversal, or was reversed already.
-- New functions only: the same on an empty database and on one with rows.

CREATE FUNCTION public.counter_debt_lock(p_store_id uuid)
RETURNS void
LANGUAGE sql
SET search_path TO ''
AS $function$
  SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('counter_debt:' || p_store_id::text, 0));
$function$;
REVOKE ALL ON FUNCTION public.counter_debt_lock(uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;

CREATE FUNCTION public.counter_customer_debts(p_store_id uuid, p_customer_id uuid DEFAULT NULL)
RETURNS TABLE (
  customer_id uuid,
  name text,
  phone text,
  own_limit numeric,
  effective_limit numeric,
  debt_total numeric,
  paid_total numeric,
  balance numeric,
  owed_since timestamptz,
  overdue boolean,
  last_sale_at timestamptz
)
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  WITH st AS (
    SELECT s.debt_default_limit, s.debt_overdue_days FROM public.counter_settings_effective(p_store_id) s
  ), cust AS (
    SELECT c.id, c.name, c.phone, c.debt_limit
    FROM public.counter_customers c
    -- Only the caller's own store (the request's store): another store's id reads nothing.
    WHERE c.store_id = p_store_id AND p_store_id = public.default_store_id()
      AND (p_customer_id IS NULL OR c.id = p_customer_id)
  ), debts AS (
    SELECT cs.customer_id AS cid, p.amount, COALESCE(cs.resolved_at, cs.posting_date) AS dated, cs.id AS sale_id
    FROM public.counter_sales cs
    JOIN public.counter_sale_payments p ON p.sale_id = cs.id AND p.method = 'debt'
    WHERE cs.store_id = p_store_id AND cs.status = 'posted' AND cs.customer_id IN (SELECT cu.id FROM cust cu)
  ), paid AS (
    -- A reversal puts an earlier repayment or write-off back on the balance.
    SELECT e.customer_id AS cid, sum(CASE WHEN e.kind = 'reversal' THEN -e.amount ELSE e.amount END) AS amount
    FROM public.counter_debt_entries e
    WHERE e.store_id = p_store_id AND e.customer_id IN (SELECT cu.id FROM cust cu)
    GROUP BY e.customer_id
  ), running AS (
    SELECT d.cid, d.dated,
      sum(d.amount) OVER (PARTITION BY d.cid ORDER BY d.dated, d.sale_id) AS cum
    FROM debts d
  ), agg AS (
    SELECT d.cid, sum(d.amount) AS debt_total, max(d.dated) AS last_sale_at FROM debts d GROUP BY d.cid
  )
  SELECT cu.id, cu.name, cu.phone, cu.debt_limit,
    COALESCE(cu.debt_limit, st.debt_default_limit),
    COALESCE(a.debt_total, 0)::numeric(12,2),
    COALESCE(pd.amount, 0)::numeric(12,2),
    (COALESCE(a.debt_total, 0) - COALESCE(pd.amount, 0))::numeric(12,2),
    os.owed_since,
    os.owed_since IS NOT NULL AND os.owed_since < now() - make_interval(days => st.debt_overdue_days),
    a.last_sale_at
  FROM cust cu
  CROSS JOIN st
  LEFT JOIN agg a ON a.cid = cu.id
  LEFT JOIN paid pd ON pd.cid = cu.id
  LEFT JOIN LATERAL (
    SELECT min(r.dated) AS owed_since FROM running r
    WHERE r.cid = cu.id AND r.cum > COALESCE(pd.amount, 0)
  ) os ON true
$function$;
REVOKE ALL ON FUNCTION public.counter_customer_debts(uuid, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.counter_customer_debts(uuid, uuid) TO service_role;

-- The store's open customer debt (sum of positive balances). Courier debt is not here (rules §5 cap).
CREATE FUNCTION public.counter_store_open_debt(p_store_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT COALESCE(sum(GREATEST(d.balance, 0)), 0)::numeric(12,2)
  FROM public.counter_customer_debts(p_store_id, NULL) d
$function$;
REVOKE ALL ON FUNCTION public.counter_store_open_debt(uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.counter_store_open_debt(uuid) TO service_role;

CREATE FUNCTION public.record_counter_debt_entry(
  p_customer_id uuid, p_kind text, p_amount numeric, p_method text, p_reason text, p_session_user uuid)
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
  SELECT d.balance INTO v_balance FROM public.counter_customer_debts(v_store, p_customer_id) d;
  IF p_amount > COALESCE(v_balance, 0) THEN
    RAISE EXCEPTION 'The amount % is more than the balance %', p_amount, COALESCE(v_balance, 0) USING ERRCODE = 'ST086';
  END IF;
  INSERT INTO public.counter_debt_entries (store_id, customer_id, kind, amount, method, reason, actor_id)
  VALUES (v_store, p_customer_id, p_kind, p_amount,
          CASE WHEN p_kind = 'repayment' THEN p_method END,
          NULLIF(trim(p_reason), ''),
          p_session_user)
  RETURNING id INTO v_id;
  RETURN (SELECT to_jsonb(d) || jsonb_build_object('entry_id', v_id)
          FROM public.counter_customer_debts(v_store, p_customer_id) d);
END;
$function$;
REVOKE ALL ON FUNCTION public.record_counter_debt_entry(uuid, text, numeric, text, text, uuid)
  FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.record_counter_debt_entry(uuid, text, numeric, text, text, uuid) TO service_role;

CREATE FUNCTION public.reverse_counter_debt_entry(p_entry_id uuid, p_reason text, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
  v_entry public.counter_debt_entries%ROWTYPE;
  v_role text;
  v_id uuid;
BEGIN
  PERFORM public.assert_row_in_store('counter_debt_entries', p_entry_id);
  v_store := public.default_store_id();
  SELECT u.role INTO v_role FROM public.users u WHERE u.id = p_session_user AND u.store_id = v_store;
  IF v_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only the owner reverses a debt entry' USING ERRCODE = 'ST089';
  END IF;
  IF COALESCE(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'A reversal needs a reason' USING ERRCODE = 'ST090';
  END IF;
  PERFORM public.counter_debt_lock(v_store);
  SELECT e.* INTO v_entry FROM public.counter_debt_entries e WHERE e.id = p_entry_id AND e.store_id = v_store;
  IF NOT FOUND OR v_entry.kind = 'reversal'
     OR EXISTS (SELECT 1 FROM public.counter_debt_entries r WHERE r.reverses_entry_id = p_entry_id) THEN
    RAISE EXCEPTION 'Debt entry % cannot be reversed', p_entry_id USING ERRCODE = 'ST092';
  END IF;
  INSERT INTO public.counter_debt_entries (store_id, customer_id, kind, amount, reason, reverses_entry_id, actor_id)
  VALUES (v_store, v_entry.customer_id, 'reversal', v_entry.amount, trim(p_reason), p_entry_id, p_session_user)
  RETURNING id INTO v_id;
  RETURN (SELECT to_jsonb(d) || jsonb_build_object('entry_id', v_id)
          FROM public.counter_customer_debts(v_store, v_entry.customer_id) d);
END;
$function$;
REVOKE ALL ON FUNCTION public.reverse_counter_debt_entry(uuid, text, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.reverse_counter_debt_entry(uuid, text, uuid) TO service_role;
