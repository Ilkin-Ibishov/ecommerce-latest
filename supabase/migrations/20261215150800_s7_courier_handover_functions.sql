-- S7 courier hand-over (design note §3, rules §6 courier settlement). A courier hands the cash of delivered orders to
-- the owner or a seller; card payments on the courier's terminal are listed but are not cash.
--   courier_order_due(order): what the courier collects on a delivered order: order_marks.to_collect (total less
--     bank transfers) less the value of lines refused at delivery (units 'out' x line total / quantity, rounded to 2).
--   courier_orders_to_settle(courier, user): delivered orders (latest 'delivered' in order_status_history after the
--     cash box start) with money due and in no active hand-over, carried by this courier (S10's orders.courier_id).
--     An order with no courier that is not a pickup (delivered before S10) shows for every courier; a pickup order
--     never does.
--   courier_cash_debts(store): per courier of the store, shortfalls less debt paid back by extra cash in hand-overs
--     that are not reopened, less write-offs; and the hand-overs waiting for the owner. S10 reads it for the courier
--     debt limit. Courier debt is never part of the customer debt cap (rules §5).
--   record_courier_handover (owner or seller): locks the orders (id order) then the cash box; ST141 for a courier
--     that is not one, an order that is not delivered after the start, has nothing due or is in an active hand-over,
--     a bad method or cash amount, or a client key reused for different details. Cash below expected leaves the gap
--     as debt; above it pays the courier's open debt first and the rest is extra cash flagged for the owner. The
--     owner's hand-over is confirmed at once; a seller's waits for the owner. The cash enters the box at once.
--   confirm_courier_handover, reopen_courier_handover (owner; ST142: not waiting, already reopened, no reason): a
--     reopen takes the cash out of expected cash, returns the orders to the list and undoes the debt it made or paid.
--     It is refused (ST142) when that would leave the courier's debt below 0: its shortfall was since paid by a later
--     hand-over's extra cash (reopen that one first) or written off.
--   write_off_courier_debt (owner; ST143: no reason, amount not above 0 or above the debt).
-- Courier steps take the cash-box lock. New functions only: the same on an empty database and on one with rows.

CREATE FUNCTION public.courier_order_due(p_order_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT GREATEST(m.to_collect - COALESCE((
    SELECT sum(round(i.line_total * e.out_qty / NULLIF(i.quantity, 0), 2))
    FROM public.order_items i
    JOIN (SELECT ev.item_id, sum(ev.quantity) AS out_qty FROM public.order_courier_events ev
          WHERE ev.order_id = p_order_id AND ev.kind = 'out' GROUP BY ev.item_id) e ON e.item_id = i.id
    WHERE i.order_id = p_order_id), 0), 0)::numeric(12,2)
  FROM public.order_marks m
  WHERE m.order_id = p_order_id
$function$;
REVOKE ALL ON FUNCTION public.courier_order_due(uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;

-- When an order was last marked delivered (null when it is not delivered now).
CREATE FUNCTION public.order_delivered_at(p_order_id uuid)
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT max(h.changed_at) FROM public.order_status_history h
  JOIN public.orders o ON o.id = h.order_id AND o.status = 'delivered'::public.order_status
  WHERE h.order_id = p_order_id AND h.new_status = 'delivered'
$function$;
REVOKE ALL ON FUNCTION public.order_delivered_at(uuid) FROM PUBLIC, anon, authenticated, store_api, service_role;

CREATE FUNCTION public.courier_orders_to_settle(p_courier_id uuid, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_start timestamptz;
BEGIN
  PERFORM public.cash_box_role(p_session_user, ARRAY['admin', 'staff']);
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_courier_id AND u.store_id = v_store AND u.role = 'courier') THEN
    RAISE EXCEPTION 'Not a courier of this store' USING ERRCODE = 'ST141';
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
        AND (o.courier_id = p_courier_id OR (o.courier_id IS NULL AND NOT o.is_pickup))
        AND NOT EXISTS (SELECT 1 FROM public.courier_handover_orders ho WHERE ho.order_id = o.id AND ho.active)
    ) x
    WHERE x.delivered_at >= v_start AND x.due > 0), '[]'::jsonb);
END;
$function$;
REVOKE ALL ON FUNCTION public.courier_orders_to_settle(uuid, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.courier_orders_to_settle(uuid, uuid) TO service_role;

CREATE FUNCTION public.courier_cash_debts(p_store_id uuid)
RETURNS TABLE (
  courier_id uuid,
  full_name text,
  phone text,
  shortfall_total numeric,
  debt_paid_total numeric,
  written_off_total numeric,
  balance numeric,
  handovers_waiting integer
)
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT u.id, u.full_name, u.phone,
    COALESCE(h.shortfall, 0)::numeric(12,2),
    COALESCE(h.debt_paid, 0)::numeric(12,2),
    COALESCE(w.amount, 0)::numeric(12,2),
    (COALESCE(h.shortfall, 0) - COALESCE(h.debt_paid, 0) - COALESCE(w.amount, 0))::numeric(12,2),
    COALESCE(h.waiting, 0)::integer
  FROM public.users u
  LEFT JOIN LATERAL (
    SELECT sum(x.shortfall) AS shortfall, sum(x.debt_paid) AS debt_paid,
      count(*) FILTER (WHERE x.status = 'waiting_owner') AS waiting
    FROM public.courier_handovers x
    WHERE x.store_id = p_store_id AND x.courier_id = u.id AND x.status <> 'reopened'
  ) h ON true
  LEFT JOIN LATERAL (
    SELECT sum(d.amount) AS amount FROM public.courier_debt_writeoffs d
    WHERE d.store_id = p_store_id AND d.courier_id = u.id
  ) w ON true
  -- Only the caller's own store (the request's store): another store's id reads nothing.
  WHERE u.store_id = p_store_id AND p_store_id = public.default_store_id() AND u.role = 'courier'
$function$;
REVOKE ALL ON FUNCTION public.courier_cash_debts(uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.courier_cash_debts(uuid) TO service_role;

CREATE FUNCTION public.record_courier_handover(
  p_courier_id uuid, p_orders jsonb, p_cash_amount numeric, p_note text, p_client_key uuid, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_role text;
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
BEGIN
  v_role := public.cash_box_role(p_session_user, ARRAY['admin', 'staff']);
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_courier_id AND u.store_id = v_store AND u.role = 'courier') THEN
    RAISE EXCEPTION 'Not a courier of this store' USING ERRCODE = 'ST141';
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
                   AND (o.courier_id = p_courier_id OR (o.courier_id IS NULL AND NOT o.is_pickup))) THEN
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
    CASE WHEN v_role = 'admin' THEN 'confirmed' ELSE 'waiting_owner' END, NULLIF(trim(p_note), ''), p_session_user,
    CASE WHEN v_role = 'admin' THEN p_session_user END, CASE WHEN v_role = 'admin' THEN now() END, p_client_key)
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
REVOKE ALL ON FUNCTION public.record_courier_handover(uuid, jsonb, numeric, text, uuid, uuid)
  FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.record_courier_handover(uuid, jsonb, numeric, text, uuid, uuid) TO service_role;

CREATE FUNCTION public.confirm_courier_handover(p_id uuid, p_session_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_row public.courier_handovers%ROWTYPE;
BEGIN
  PERFORM public.cash_box_role(p_session_user, ARRAY['admin']);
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
REVOKE ALL ON FUNCTION public.confirm_courier_handover(uuid, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.confirm_courier_handover(uuid, uuid) TO service_role;

CREATE FUNCTION public.reopen_courier_handover(p_id uuid, p_reason text, p_session_user uuid)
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
  PERFORM public.cash_box_role(p_session_user, ARRAY['admin']);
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
REVOKE ALL ON FUNCTION public.reopen_courier_handover(uuid, text, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.reopen_courier_handover(uuid, text, uuid) TO service_role;

CREATE FUNCTION public.write_off_courier_debt(p_courier_id uuid, p_amount numeric, p_reason text, p_session_user uuid)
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
  PERFORM public.cash_box_role(p_session_user, ARRAY['admin']);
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
REVOKE ALL ON FUNCTION public.write_off_courier_debt(uuid, numeric, text, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.write_off_courier_debt(uuid, numeric, text, uuid) TO service_role;
