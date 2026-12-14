-- S7 till close (design note docs/archive/design-notes/s7-till-close.md §1, §3; rules §6). The cash box's functions:
--   cash_box_lock(store): the store's cash-box lock; a start, a count and a close take it.
--   cash_box_totals(store): the cumulative cash totals per kind, signed (money out is negative). The one place the
--     list of kinds lives: S8 adds cash expenses and S11 cash refunds by replacing it. A new kind must start from
--     rows that did not exist before (a missing key in an older snapshot counts as 0).
--   cash_box_expected(store): the last start or close, the totals now, each kind's amount since then and the
--     expected cash (the last kept amount + every kind's change).
--   cash_count_amount(counts): the amount of a count by denomination (ST122 for anything but whole counts >= 0 of
--     200, 100, 50, 20, 10, 5, 1 AZN and 0.50, 0.20, 0.10, 0.05, 0.03, 0.01).
--   cash_box_state(user): what the box page shows. The owner sees everything; a seller only whether the box is
--     started, since when, and their own counts of this period (a blind count: no expected cash before counting).
--   start_cash_box (owner, once: ST120, ST121), record_cash_count (owner or seller), close_cash_box (owner or
--     seller: ST123 count first or count again, ST124 reason, ST125 kept amount, ST126 who took the rest, ST128 the
--     period was closed meanwhile), approve_cash_close (owner: ST127).
-- Role refusals are ST120 (couriers and unknown users get nothing). New functions only: the same on an empty
-- database and on one with rows.

CREATE FUNCTION public.cash_box_lock(p_store_id uuid)
RETURNS void
LANGUAGE sql
SET search_path TO ''
AS $function$
  SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cash_box:' || p_store_id::text, 0));
$function$;
REVOKE ALL ON FUNCTION public.cash_box_lock(uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;

CREATE FUNCTION public.cash_box_totals(p_store_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  WITH mv AS (
    -- A reversal counts against the kind of the movement it undoes.
    SELECT COALESCE(o.kind, m.kind) AS kind, CASE WHEN m.kind = 'reversal' THEN -m.amount ELSE m.amount END AS amount
    FROM public.cash_movements m
    LEFT JOIN public.cash_movements o ON o.id = m.reverses_id
    WHERE m.store_id = p_store_id
  )
  SELECT jsonb_build_object(
    'sales_cash', (SELECT COALESCE(sum(p.amount), 0) FROM public.counter_sale_payments p
                   JOIN public.counter_sales s ON s.id = p.sale_id
                   WHERE p.store_id = p_store_id AND p.method = 'cash' AND s.status = 'posted'),
    'debt_repaid_cash', (SELECT COALESCE(sum(CASE WHEN e.kind = 'reversal' THEN -e.amount ELSE e.amount END), 0)
                         FROM public.counter_debt_entries e
                         LEFT JOIN public.counter_debt_entries o ON o.id = e.reverses_entry_id
                         WHERE e.store_id = p_store_id AND COALESCE(o.kind, e.kind) = 'repayment'
                           AND COALESCE(o.method, e.method) = 'cash'),
    'deposits_cash', (SELECT COALESCE(sum(r.amount), 0) FROM public.reservation_payments r
                      WHERE r.store_id = p_store_id AND r.method = 'cash'),
    'courier_cash', (SELECT COALESCE(sum(h.cash_amount), 0) FROM public.courier_handovers h
                     WHERE h.store_id = p_store_id AND h.status <> 'reopened'),
    'top_up', (SELECT COALESCE(sum(mv.amount), 0) FROM mv WHERE mv.kind = 'top_up'),
    'owner_take_out', (SELECT -COALESCE(sum(mv.amount), 0) FROM mv WHERE mv.kind = 'owner_take_out'),
    'deposit_refund', (SELECT -COALESCE(sum(mv.amount), 0) FROM mv WHERE mv.kind = 'deposit_refund')
  )
$function$;
REVOKE ALL ON FUNCTION public.cash_box_totals(uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;

CREATE FUNCTION public.cash_box_expected(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
DECLARE
  v_last public.cash_closes%ROWTYPE;
  v_now jsonb;
  v_period jsonb := '{}'::jsonb;
  v_sum numeric := 0;
  v_key text;
  v_val text;
  v_delta numeric;
BEGIN
  -- The last row of the chain: the start or close no close follows yet.
  SELECT c.* INTO v_last FROM public.cash_closes c
  WHERE c.store_id = p_store_id
    AND NOT EXISTS (SELECT 1 FROM public.cash_closes n WHERE n.prev_close_id = c.id);
  IF NOT FOUND THEN
    RETURN jsonb_build_object('started', false);
  END IF;
  v_now := public.cash_box_totals(p_store_id);
  FOR v_key, v_val IN SELECT t.key, t.value FROM jsonb_each_text(v_now) t LOOP
    v_delta := v_val::numeric - COALESCE((v_last.totals ->> v_key)::numeric, 0);
    v_period := v_period || jsonb_build_object(v_key, v_delta);
    v_sum := v_sum + v_delta;
  END LOOP;
  RETURN jsonb_build_object(
    'started', true,
    'period_close_id', v_last.id,
    'period_kind', v_last.kind,
    'since', v_last.closed_at,
    'opening', v_last.kept_amount,
    'totals', v_now,
    'period', v_period,
    'expected', (v_last.kept_amount + v_sum)::numeric(12,2));
END;
$function$;
REVOKE ALL ON FUNCTION public.cash_box_expected(uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;

CREATE FUNCTION public.cash_count_amount(p_counts jsonb)
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO ''
AS $function$
DECLARE
  v_key text;
  v_val jsonb;
  v_n numeric;
  v_sum numeric := 0;
BEGIN
  IF p_counts IS NULL OR jsonb_typeof(p_counts) <> 'object' THEN
    RAISE EXCEPTION 'A count is an object of denominations' USING ERRCODE = 'ST122';
  END IF;
  FOR v_key, v_val IN SELECT t.key, t.value FROM jsonb_each(p_counts) t LOOP
    IF v_key NOT IN ('200', '100', '50', '20', '10', '5', '1', '0.50', '0.20', '0.10', '0.05', '0.03', '0.01') THEN
      RAISE EXCEPTION 'Unknown denomination %', v_key USING ERRCODE = 'ST122';
    END IF;
    IF jsonb_typeof(v_val) <> 'number' THEN
      RAISE EXCEPTION 'The count of % is not a number', v_key USING ERRCODE = 'ST122';
    END IF;
    v_n := (v_val #>> '{}')::numeric;
    IF v_n < 0 OR v_n <> trunc(v_n) OR v_n > 100000 THEN
      RAISE EXCEPTION 'The count of % must be a whole number from 0 to 100000', v_key USING ERRCODE = 'ST122';
    END IF;
    v_sum := v_sum + v_n * v_key::numeric;
  END LOOP;
  RETURN v_sum::numeric(12,2);
END;
$function$;
REVOKE ALL ON FUNCTION public.cash_count_amount(jsonb) FROM PUBLIC, anon, authenticated, store_api, service_role;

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

CREATE FUNCTION public.cash_box_state(p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_role text := public.cash_box_role(p_session_user, ARRAY['admin', 'staff']);
  v_state jsonb := public.cash_box_expected(v_store);
  v_counts jsonb;
BEGIN
  IF NOT (v_state ->> 'started')::boolean THEN
    RETURN jsonb_build_object('started', false, 'role', v_role);
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', c.id, 'counts', c.counts, 'counted_amount', c.counted_amount, 'expected_amount', c.expected_amount,
      'difference', c.counted_amount - c.expected_amount, 'created_at', c.created_at) ORDER BY c.created_at, c.id), '[]')
    INTO v_counts
  FROM public.cash_counts c
  WHERE c.period_close_id = (v_state ->> 'period_close_id')::uuid AND c.counted_by = p_session_user;
  IF v_role = 'staff' THEN
    -- A blind count: the seller learns expected cash only from their own count.
    RETURN jsonb_build_object('started', true, 'role', v_role, 'period_close_id', v_state -> 'period_close_id',
      'since', v_state -> 'since', 'my_counts', v_counts);
  END IF;
  RETURN v_state || jsonb_build_object('role', v_role, 'my_counts', v_counts,
    'closes_waiting', (SELECT count(*) FROM public.cash_closes c
                       WHERE c.store_id = v_store AND c.needs_owner AND c.approved_at IS NULL),
    'handovers_waiting', (SELECT count(*) FROM public.courier_handovers h
                          WHERE h.store_id = v_store AND h.status = 'waiting_owner'));
END;
$function$;
REVOKE ALL ON FUNCTION public.cash_box_state(uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.cash_box_state(uuid) TO service_role;

CREATE FUNCTION public.start_cash_box(p_counts jsonb, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_amount numeric;
  v_row public.cash_closes%ROWTYPE;
BEGIN
  PERFORM public.cash_box_role(p_session_user, ARRAY['admin']);
  v_amount := public.cash_count_amount(p_counts);
  PERFORM public.cash_box_lock(v_store);
  IF EXISTS (SELECT 1 FROM public.cash_closes c WHERE c.store_id = v_store) THEN
    RAISE EXCEPTION 'The cash box is already started' USING ERRCODE = 'ST121';
  END IF;
  INSERT INTO public.cash_closes (store_id, kind, opening_amount, expected_amount, counted_amount, difference,
    kept_amount, taken_out_amount, totals, closed_by)
  VALUES (v_store, 'start', v_amount, v_amount, v_amount, 0, v_amount, 0, public.cash_box_totals(v_store),
    p_session_user)
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;
REVOKE ALL ON FUNCTION public.start_cash_box(jsonb, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.start_cash_box(jsonb, uuid) TO service_role;

CREATE FUNCTION public.record_cash_count(p_counts jsonb, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_amount numeric;
  v_state jsonb;
  v_row public.cash_counts%ROWTYPE;
  v_normal jsonb;
BEGIN
  PERFORM public.cash_box_role(p_session_user, ARRAY['admin', 'staff']);
  v_amount := public.cash_count_amount(p_counts);
  -- Keep only the denominations counted, as whole numbers.
  SELECT COALESCE(jsonb_object_agg(t.key, (t.value #>> '{}')::numeric::integer), '{}'::jsonb) INTO v_normal
  FROM jsonb_each(p_counts) t WHERE (t.value #>> '{}')::numeric > 0;
  PERFORM public.cash_box_lock(v_store);
  v_state := public.cash_box_expected(v_store);
  IF NOT (v_state ->> 'started')::boolean THEN
    RAISE EXCEPTION 'The cash box is not started yet' USING ERRCODE = 'ST121';
  END IF;
  -- clock_timestamp: two counts in one transaction still keep their order.
  INSERT INTO public.cash_counts (store_id, period_close_id, counts, counted_amount, expected_amount, counted_by,
    created_at)
  VALUES (v_store, (v_state ->> 'period_close_id')::uuid, v_normal, v_amount, (v_state ->> 'expected')::numeric,
    p_session_user, clock_timestamp())
  RETURNING * INTO v_row;
  RETURN jsonb_build_object('id', v_row.id, 'period_close_id', v_row.period_close_id, 'counts', v_row.counts,
    'counted_amount', v_row.counted_amount, 'expected_amount', v_row.expected_amount,
    'difference', v_row.counted_amount - v_row.expected_amount, 'created_at', v_row.created_at,
    'counts_in_period', (SELECT count(*) FROM public.cash_counts c
                         WHERE c.period_close_id = v_row.period_close_id AND c.counted_by = p_session_user));
END;
$function$;
REVOKE ALL ON FUNCTION public.record_cash_count(jsonb, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.record_cash_count(jsonb, uuid) TO service_role;

CREATE FUNCTION public.close_cash_box(
  p_period_close_id uuid, p_kept_amount numeric, p_taken_by uuid, p_reason text, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_role text;
  v_state jsonb;
  v_count public.cash_counts%ROWTYPE;
  v_first public.cash_counts%ROWTYPE;
  v_n integer;
  v_expected numeric;
  v_diff numeric;
  v_taken numeric;
  v_row public.cash_closes%ROWTYPE;
BEGIN
  v_role := public.cash_box_role(p_session_user, ARRAY['admin', 'staff']);
  PERFORM public.cash_box_lock(v_store);
  v_state := public.cash_box_expected(v_store);
  IF NOT (v_state ->> 'started')::boolean THEN
    RAISE EXCEPTION 'The cash box is not started yet' USING ERRCODE = 'ST121';
  END IF;
  IF p_period_close_id IS DISTINCT FROM (v_state ->> 'period_close_id')::uuid THEN
    RAISE EXCEPTION 'This period was closed meanwhile' USING ERRCODE = 'ST128';
  END IF;
  SELECT c.* INTO v_count FROM public.cash_counts c
  WHERE c.period_close_id = p_period_close_id AND c.counted_by = p_session_user
  ORDER BY c.created_at DESC, c.id DESC LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Count the cash before closing' USING ERRCODE = 'ST123';
  END IF;
  SELECT count(*) INTO v_n FROM public.cash_counts c
  WHERE c.period_close_id = p_period_close_id AND c.counted_by = p_session_user;
  SELECT c.* INTO v_first FROM public.cash_counts c
  WHERE c.period_close_id = p_period_close_id AND c.counted_by = p_session_user
  ORDER BY c.created_at, c.id LIMIT 1;
  v_expected := (v_state ->> 'expected')::numeric;
  v_diff := v_count.counted_amount - v_expected;
  IF v_diff <> 0 AND v_n < 2 THEN
    RAISE EXCEPTION 'The count differs from expected cash: count again' USING ERRCODE = 'ST123';
  END IF;
  IF v_diff <> 0 AND COALESCE(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'A difference needs a reason' USING ERRCODE = 'ST124';
  END IF;
  IF p_kept_amount IS NULL OR p_kept_amount < 0 OR p_kept_amount > v_count.counted_amount
     OR p_kept_amount <> round(p_kept_amount, 2) THEN
    RAISE EXCEPTION 'The amount kept must be from 0 to the counted %', v_count.counted_amount USING ERRCODE = 'ST125';
  END IF;
  v_taken := v_count.counted_amount - p_kept_amount;
  IF v_taken > 0 AND (p_taken_by IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.users u WHERE u.id = p_taken_by AND u.store_id = v_store AND u.role IN ('admin', 'staff'))) THEN
    RAISE EXCEPTION 'Name the owner or seller who took the rest' USING ERRCODE = 'ST126';
  END IF;
  -- A seller's close goes to the owner when the last count or the first one was more than 5 AZN off: a recount
  -- that matches only after the seller saw the gap still reaches the owner.
  INSERT INTO public.cash_closes (store_id, kind, prev_close_id, count_id, opening_amount, expected_amount,
    counted_amount, difference, first_difference, kept_amount, taken_out_amount, taken_by, reason, totals, closed_by,
    needs_owner)
  VALUES (v_store, 'close', p_period_close_id, v_count.id, (v_state ->> 'opening')::numeric, v_expected,
    v_count.counted_amount, v_diff, v_first.counted_amount - v_first.expected_amount, p_kept_amount, v_taken,
    CASE WHEN v_taken > 0 THEN p_taken_by END, NULLIF(trim(p_reason), ''), v_state -> 'totals', p_session_user,
    v_role = 'staff' AND (abs(v_diff) > 5 OR abs(v_first.counted_amount - v_first.expected_amount) > 5))
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row) || jsonb_build_object('period', v_state -> 'period');
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'This period was closed meanwhile' USING ERRCODE = 'ST128';
END;
$function$;
REVOKE ALL ON FUNCTION public.close_cash_box(uuid, numeric, uuid, text, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.close_cash_box(uuid, numeric, uuid, text, uuid) TO service_role;

CREATE FUNCTION public.approve_cash_close(p_close_id uuid, p_note text, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_role text;
  v_row public.cash_closes%ROWTYPE;
BEGIN
  PERFORM public.assert_row_in_store('cash_closes', p_close_id);
  SELECT u.role INTO v_role FROM public.users u
  WHERE u.id = p_session_user AND u.store_id = public.default_store_id();
  IF v_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only the owner approves a close' USING ERRCODE = 'ST127';
  END IF;
  SELECT c.* INTO v_row FROM public.cash_closes c
  WHERE c.id = p_close_id AND c.store_id = public.default_store_id() FOR UPDATE;
  IF NOT FOUND OR NOT v_row.needs_owner OR v_row.approved_at IS NOT NULL THEN
    RAISE EXCEPTION 'This close is not waiting for the owner' USING ERRCODE = 'ST127';
  END IF;
  IF p_note IS NOT NULL AND char_length(p_note) > 500 THEN
    RAISE EXCEPTION 'A note is at most 500 characters' USING ERRCODE = 'ST127';
  END IF;
  UPDATE public.cash_closes SET approved_by = p_session_user, approved_at = now(), approval_note = NULLIF(trim(p_note), '')
  WHERE id = p_close_id
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;
REVOKE ALL ON FUNCTION public.approve_cash_close(uuid, text, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.approve_cash_close(uuid, text, uuid) TO service_role;
