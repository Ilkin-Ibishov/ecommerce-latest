-- #539 F3 (rbac-v1.md §9.3, §10.2, Appendix B rows 16, 20, 45, 50, 72; S29, S43): courier cash checks
-- permissions instead of cash_box_role. Accepting cash needs counter.manage; the hand-over is confirmed at once
-- only for a holder of money.manage, otherwise it waits (waiting_owner). Confirm and reopen need money.manage,
-- a debt write-off money.out, the list of orders to settle counter.view. Who may hand over (courier or seller)
-- is eligibility and stays.
-- Each body is copied from its latest definition (named per function); only the role checks change. Signatures,
-- SECURITY DEFINER/INVOKER, search_path and grants are unchanged (CREATE OR REPLACE keeps grants). A pure refusal is
-- now RB001 (403 missing_permission, from require_permission); outcome branches keep their codes. Every function that
-- checks a permission carries COMMENT 'perm:<expr>' (registry RPC_PERMISSIONS, §9.1). No rows change, so this applies
-- to an empty database and to one with data.
-- Rollback: supabase/rollbacks/20261221110200_rbac_courier_cash_functions.down.sql

-- record_courier_handover: source 20261219175400_self_delivery_review.sql.
CREATE OR REPLACE FUNCTION public.record_courier_handover(p_courier_id uuid, p_orders jsonb, p_cash_amount numeric, p_note text, p_client_key uuid, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_role text;
  v_confirm boolean;
  v_prev public.courier_handovers%ROWTYPE;
  v_row public.courier_handovers%ROWTYPE;
  v_start timestamptz;
  v_ids uuid[];
  v_n integer;
  v_line record;
  v_due numeric;
  v_expected numeric := 0;
  v_card numeric := 0;
  v_debt numeric;
  v_surplus numeric;
  v_shortfall numeric := 0;
  v_paid numeric := 0;
  v_extra numeric := 0;
  v_role_of text;
BEGIN
  v_role := public.require_permission(p_session_user, ARRAY['counter.manage']);
  v_confirm := public.has_permission(p_session_user, 'money.manage');
  -- #494 (Q-12): a seller who carried orders hands over like a courier.
  SELECT u.role INTO v_role_of FROM public.users u WHERE u.id = p_courier_id AND u.store_id = v_store;
  IF v_role_of IS NULL OR v_role_of NOT IN ('courier', 'staff') THEN
    RAISE EXCEPTION 'Not a courier or seller of this store' USING ERRCODE = 'ST141';
  END IF;
  IF p_cash_amount IS NULL OR p_cash_amount < 0 OR p_cash_amount <> round(p_cash_amount, 2) OR p_cash_amount > 9999999999 THEN
    RAISE EXCEPTION 'The cash handed over must be 0 or more with at most two decimals' USING ERRCODE = 'ST141';
  END IF;
  IF p_note IS NOT NULL AND char_length(p_note) > 500 THEN
    RAISE EXCEPTION 'A note is at most 500 characters' USING ERRCODE = 'ST141';
  END IF;
  IF p_orders IS NULL OR jsonb_typeof(p_orders) <> 'array' OR jsonb_array_length(p_orders) = 0
     OR jsonb_array_length(p_orders) > 200 THEN
    RAISE EXCEPTION 'Tick 1 to 200 orders' USING ERRCODE = 'ST141';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_orders) e
             WHERE jsonb_typeof(e) <> 'object' OR e ->> 'method' IS NULL OR e ->> 'method' NOT IN ('cash', 'card')
                OR e ->> 'order_id' IS NULL
                OR e ->> 'order_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') THEN
    RAISE EXCEPTION 'Each order needs an id and a method, cash or card' USING ERRCODE = 'ST141';
  END IF;
  SELECT array_agg(DISTINCT (e ->> 'order_id')::uuid), count(*) INTO v_ids, v_n FROM jsonb_array_elements(p_orders) e;
  IF array_length(v_ids, 1) <> v_n THEN
    RAISE EXCEPTION 'An order is ticked twice' USING ERRCODE = 'ST141';
  END IF;
  PERFORM public.assert_rows_in_store('orders', v_ids);
  -- Lock order: the order rows (by id), then the cash box.
  PERFORM 1 FROM public.orders o WHERE o.id = ANY (v_ids) ORDER BY o.id FOR UPDATE;
  PERFORM public.cash_box_lock(v_store);
  IF p_client_key IS NOT NULL THEN
    SELECT h.* INTO v_prev FROM public.courier_handovers h WHERE h.store_id = v_store AND h.client_key = p_client_key;
    IF FOUND THEN
      IF v_prev.courier_id <> p_courier_id OR v_prev.cash_amount <> p_cash_amount
         OR (SELECT array_agg(ho.order_id::text || ':' || ho.method ORDER BY ho.order_id)
             FROM public.courier_handover_orders ho WHERE ho.handover_id = v_prev.id)
            IS DISTINCT FROM (SELECT array_agg((e ->> 'order_id')::uuid::text || ':' || (e ->> 'method')
                                               ORDER BY (e ->> 'order_id')::uuid)
                              FROM jsonb_array_elements(p_orders) e) THEN
        RAISE EXCEPTION 'This request key was used for another hand-over' USING ERRCODE = 'ST141';
      END IF;
      RETURN to_jsonb(v_prev) || jsonb_build_object('replayed', true);
    END IF;
  END IF;
  SELECT c.closed_at INTO v_start FROM public.cash_closes c WHERE c.store_id = v_store AND c.kind = 'start';
  IF v_start IS NULL THEN
    RAISE EXCEPTION 'The cash box is not started yet' USING ERRCODE = 'ST121';
  END IF;
  FOR v_line IN
    SELECT (e ->> 'order_id')::uuid AS order_id, e ->> 'method' AS method FROM jsonb_array_elements(p_orders) e
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = v_line.order_id AND o.store_id = v_store
                   AND o.status = 'delivered'::public.order_status)
       OR public.order_delivered_at(v_line.order_id) < v_start THEN
      RAISE EXCEPTION 'Order % is not delivered since the cash box start', v_line.order_id USING ERRCODE = 'ST141';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = v_line.order_id
                   AND (o.courier_id = p_courier_id OR o.carrier_user_id = p_courier_id
                        OR (v_role_of = 'courier' AND o.courier_id IS NULL AND o.carrier_user_id IS NULL AND NOT o.is_pickup))
                   AND COALESCE(o.delivery_kind, 'own_courier') = 'own_courier'
                   AND NOT EXISTS (SELECT 1 FROM public.pickup_payments pp
                                   WHERE pp.store_id = o.store_id AND pp.order_id = o.id)) THEN
      RAISE EXCEPTION 'Order % was not carried by this courier', v_line.order_id USING ERRCODE = 'ST141';
    END IF;
    IF EXISTS (SELECT 1 FROM public.courier_handover_orders ho WHERE ho.order_id = v_line.order_id AND ho.active) THEN
      RAISE EXCEPTION 'Order % is already in a hand-over', v_line.order_id USING ERRCODE = 'ST141';
    END IF;
    v_due := public.courier_order_due(v_line.order_id);
    IF v_due <= 0 THEN
      RAISE EXCEPTION 'Nothing is due on order %', v_line.order_id USING ERRCODE = 'ST141';
    END IF;
    IF v_line.method = 'cash' THEN
      v_expected := v_expected + v_due;
    ELSE
      v_card := v_card + v_due;
    END IF;
  END LOOP;
  IF p_cash_amount < v_expected THEN
    v_shortfall := v_expected - p_cash_amount;
  ELSE
    v_surplus := p_cash_amount - v_expected;
    SELECT GREATEST(d.balance, 0) INTO v_debt FROM public.courier_cash_debts(v_store) d WHERE d.courier_id = p_courier_id;
    v_paid := LEAST(v_surplus, COALESCE(v_debt, 0));
    v_extra := v_surplus - v_paid;
  END IF;
  INSERT INTO public.courier_handovers (store_id, courier_id, cash_amount, expected_cash, card_amount, shortfall,
    debt_paid, extra_amount, status, note, accepted_by, confirmed_by, confirmed_at, client_key)
  VALUES (v_store, p_courier_id, p_cash_amount, v_expected, v_card, v_shortfall, v_paid, v_extra,
    CASE WHEN v_confirm THEN 'confirmed' ELSE 'waiting_owner' END, NULLIF(trim(p_note), ''), p_session_user,
    CASE WHEN v_confirm THEN p_session_user END, CASE WHEN v_confirm THEN now() END, p_client_key)
  RETURNING * INTO v_row;
  INSERT INTO public.courier_handover_orders (handover_id, store_id, order_id, method, cash_expected, card_amount)
  SELECT v_row.id, v_store, (e ->> 'order_id')::uuid, e ->> 'method',
    CASE WHEN e ->> 'method' = 'cash' THEN public.courier_order_due((e ->> 'order_id')::uuid) ELSE 0 END,
    CASE WHEN e ->> 'method' = 'card' THEN public.courier_order_due((e ->> 'order_id')::uuid) ELSE 0 END
  FROM jsonb_array_elements(p_orders) e;
  RETURN to_jsonb(v_row) || jsonb_build_object('courier_balance',
    (SELECT d.balance FROM public.courier_cash_debts(v_store) d WHERE d.courier_id = p_courier_id));
END;
$function$;
COMMENT ON FUNCTION public.record_courier_handover(uuid, jsonb, numeric, text, uuid, uuid) IS 'perm:counter.manage';

-- confirm_courier_handover: source 20261215150800_s7_courier_handover_functions.sql.
CREATE OR REPLACE FUNCTION public.confirm_courier_handover(p_id uuid, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_row public.courier_handovers%ROWTYPE;
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['money.manage']);
  PERFORM public.assert_row_in_store('courier_handovers', p_id);
  SELECT h.* INTO v_row FROM public.courier_handovers h
  WHERE h.id = p_id AND h.store_id = public.default_store_id() FOR UPDATE;
  IF NOT FOUND OR v_row.status <> 'waiting_owner' THEN
    RAISE EXCEPTION 'This hand-over is not waiting for the owner' USING ERRCODE = 'ST142';
  END IF;
  UPDATE public.courier_handovers SET status = 'confirmed', confirmed_by = p_session_user, confirmed_at = now()
  WHERE id = p_id RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;
COMMENT ON FUNCTION public.confirm_courier_handover(uuid, uuid) IS 'perm:money.manage';

-- reopen_courier_handover: source 20261215150800_s7_courier_handover_functions.sql.
CREATE OR REPLACE FUNCTION public.reopen_courier_handover(p_id uuid, p_reason text, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_row public.courier_handovers%ROWTYPE;
  v_after numeric;
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['money.manage']);
  PERFORM public.assert_row_in_store('courier_handovers', p_id);
  IF COALESCE(trim(p_reason), '') = '' OR char_length(p_reason) > 500 THEN
    RAISE EXCEPTION 'A reopen needs a reason of at most 500 characters' USING ERRCODE = 'ST142';
  END IF;
  -- Lock order as a hand-over: the order rows, then the cash box.
  PERFORM 1 FROM public.orders o
  WHERE o.id IN (SELECT ho.order_id FROM public.courier_handover_orders ho WHERE ho.handover_id = p_id)
  ORDER BY o.id FOR UPDATE;
  PERFORM public.cash_box_lock(v_store);
  SELECT h.* INTO v_row FROM public.courier_handovers h WHERE h.id = p_id AND h.store_id = v_store FOR UPDATE;
  IF NOT FOUND OR v_row.status = 'reopened' THEN
    RAISE EXCEPTION 'This hand-over is already reopened' USING ERRCODE = 'ST142';
  END IF;
  SELECT d.balance - v_row.shortfall + v_row.debt_paid INTO v_after
  FROM public.courier_cash_debts(v_store) d WHERE d.courier_id = v_row.courier_id;
  IF v_after < 0 THEN
    RAISE EXCEPTION 'Reopening this hand-over would leave the courier''s debt at %: its shortfall was paid later or written off',
      v_after USING ERRCODE = 'ST142';
  END IF;
  UPDATE public.courier_handovers
  SET status = 'reopened', reopened_by = p_session_user, reopened_at = now(), reopen_reason = trim(p_reason)
  WHERE id = p_id RETURNING * INTO v_row;
  UPDATE public.courier_handover_orders SET active = false WHERE handover_id = p_id AND active;
  RETURN to_jsonb(v_row);
END;
$function$;
COMMENT ON FUNCTION public.reopen_courier_handover(uuid, text, uuid) IS 'perm:money.manage';

-- write_off_courier_debt: source 20261215150800_s7_courier_handover_functions.sql.
CREATE OR REPLACE FUNCTION public.write_off_courier_debt(p_courier_id uuid, p_amount numeric, p_reason text, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_balance numeric;
  v_id uuid;
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['money.out']);
  IF COALESCE(trim(p_reason), '') = '' OR char_length(p_reason) > 500 THEN
    RAISE EXCEPTION 'A write-off needs a reason of at most 500 characters' USING ERRCODE = 'ST143';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) THEN
    RAISE EXCEPTION 'An amount must be above 0 with at most two decimals' USING ERRCODE = 'ST143';
  END IF;
  PERFORM public.cash_box_lock(v_store);
  SELECT d.balance INTO v_balance FROM public.courier_cash_debts(v_store) d WHERE d.courier_id = p_courier_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not a courier of this store' USING ERRCODE = 'ST143';
  END IF;
  IF p_amount > v_balance THEN
    RAISE EXCEPTION 'The amount % is more than the debt %', p_amount, v_balance USING ERRCODE = 'ST143';
  END IF;
  INSERT INTO public.courier_debt_writeoffs (store_id, courier_id, amount, reason, actor_id)
  VALUES (v_store, p_courier_id, p_amount, trim(p_reason), p_session_user)
  RETURNING id INTO v_id;
  RETURN (SELECT to_jsonb(d) || jsonb_build_object('writeoff_id', v_id)
          FROM public.courier_cash_debts(v_store) d WHERE d.courier_id = p_courier_id);
END;
$function$;
COMMENT ON FUNCTION public.write_off_courier_debt(uuid, numeric, text, uuid) IS 'perm:money.out';

-- courier_orders_to_settle: source 20261219175400_self_delivery_review.sql.
CREATE OR REPLACE FUNCTION public.courier_orders_to_settle(p_courier_id uuid, p_session_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_start timestamptz;
  v_role_of text;
BEGIN
  PERFORM public.require_permission(p_session_user, ARRAY['counter.view']);
  -- #494 (Q-12): a seller who carried orders hands over like a courier.
  SELECT u.role INTO v_role_of FROM public.users u WHERE u.id = p_courier_id AND u.store_id = v_store;
  IF v_role_of IS NULL OR v_role_of NOT IN ('courier', 'staff') THEN
    RAISE EXCEPTION 'Not a courier or seller of this store' USING ERRCODE = 'ST141';
  END IF;
  SELECT c.closed_at INTO v_start FROM public.cash_closes c WHERE c.store_id = v_store AND c.kind = 'start';
  IF v_start IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(x ORDER BY x.delivered_at, x.order_id)
    FROM (
      SELECT o.id AS order_id, o.customer_name, o.customer_phone, o.total_azn, m.paid_by_transfer,
        public.order_delivered_at(o.id) AS delivered_at, public.courier_order_due(o.id) AS due
      FROM public.orders o
      JOIN public.order_marks m ON m.order_id = o.id
      WHERE o.store_id = v_store AND o.status = 'delivered'::public.order_status
        AND (o.courier_id = p_courier_id OR o.carrier_user_id = p_courier_id
             OR (v_role_of = 'courier' AND o.courier_id IS NULL AND o.carrier_user_id IS NULL AND NOT o.is_pickup))
        -- A service or post order has no courier's cash; one paid at hand-over (pickup_payments) is already counted.
        AND COALESCE(o.delivery_kind, 'own_courier') = 'own_courier'
        AND NOT EXISTS (SELECT 1 FROM public.pickup_payments pp WHERE pp.store_id = o.store_id AND pp.order_id = o.id)
        AND NOT EXISTS (SELECT 1 FROM public.courier_handover_orders ho WHERE ho.order_id = o.id AND ho.active)
    ) x
    WHERE x.delivered_at >= v_start AND x.due > 0), '[]'::jsonb);
END;
$function$;
COMMENT ON FUNCTION public.courier_orders_to_settle(uuid, uuid) IS 'perm:counter.view';
