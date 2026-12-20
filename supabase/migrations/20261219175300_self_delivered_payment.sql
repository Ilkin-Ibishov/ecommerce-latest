-- #494 (FR-02, BR-12, Q-12): an order the owner or a seller carried records how the customer paid, like a pickup order.
-- set_self_delivered: on a shipped order carried by the owner or a seller (carrier set, no courier), what is still owed
--   goes into pickup_payments (cash into the cash box, card into card money) and the order is delivered. No courier
--   debt is created. The cash box counts since its last close, so cash recorded after a close counts in the next one.
-- guard_pickup_payment (ST147): such an order cannot become delivered with money owed and no payment recorded.
-- courier_orders_to_settle, record_courier_handover: an order carried by the owner or a seller is not a courier's to
--   settle (it was counted when delivered). Latest definitions are in the schema snapshot; only the order filter changes.
-- Same signatures, security and grants for the replaced functions.
CREATE FUNCTION public.set_self_delivered(p_order uuid, p_method text, p_actor uuid)
RETURNS TABLE(old_status text, new_status text, delivery_fee_azn numeric, total_azn numeric, restocked_count integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_due numeric;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  PERFORM public.cash_box_role(p_actor, ARRAY['admin', 'staff']);
  IF p_method IS NULL OR p_method NOT IN ('cash', 'card') THEN
    RAISE EXCEPTION 'The customer pays cash or card' USING ERRCODE = 'ST146';
  END IF;
  SELECT o.id, o.store_id, o.status, o.is_pickup, o.carrier_user_id, o.courier_id INTO v_order
  FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;
  IF v_order.is_pickup OR v_order.carrier_user_id IS NULL OR v_order.courier_id IS NOT NULL
     OR v_order.status <> 'shipped'::public.order_status THEN
    RAISE EXCEPTION 'Order % is not on its way with the owner or a seller', p_order USING ERRCODE = 'DL028';
  END IF;
  -- BR-12, Q-12: what the customer still owed goes into the cash box (cash) or card money at once. The cash box always
  -- counts since its last close, so money recorded after a close counts in the next one and is never left out.
  SELECT m.to_collect INTO v_due FROM public.order_marks AS m WHERE m.order_id = p_order;
  IF COALESCE(v_due, 0) > 0 THEN
    INSERT INTO public.pickup_payments (store_id, order_id, method, amount, actor_id)
    VALUES (v_order.store_id, p_order, p_method, v_due, p_actor);
  END IF;
  RETURN QUERY SELECT * FROM public.set_order_status(p_order, 'delivered'::public.order_status, p_actor, NULL);
END;
$function$;

REVOKE ALL ON FUNCTION public.set_self_delivered(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_self_delivered(uuid, text, uuid) TO service_role, store_api;

CREATE OR REPLACE FUNCTION public.guard_pickup_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  -- #494: an order the owner or a seller carried (carrier set, no courier) records its payment like a pickup order.
  IF (NEW.is_pickup OR (NEW.carrier_user_id IS NOT NULL AND NEW.courier_id IS NULL))
     AND NEW.status = 'delivered'::public.order_status AND OLD.status IS DISTINCT FROM NEW.status
     AND EXISTS (SELECT 1 FROM public.order_marks m WHERE m.order_id = NEW.id AND m.to_collect > 0)
     AND NOT EXISTS (SELECT 1 FROM public.pickup_payments p WHERE p.store_id = NEW.store_id AND p.order_id = NEW.id) THEN
    RAISE EXCEPTION 'Record how the customer paid before handing the order over' USING ERRCODE = 'ST147';
  END IF;
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.courier_orders_to_settle(p_courier_id uuid, p_session_user uuid)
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
        AND (o.courier_id = p_courier_id OR (o.courier_id IS NULL AND o.carrier_user_id IS NULL AND NOT o.is_pickup))
        AND NOT EXISTS (SELECT 1 FROM public.courier_handover_orders ho WHERE ho.order_id = o.id AND ho.active)
    ) x
    WHERE x.delivered_at >= v_start AND x.due > 0), '[]'::jsonb);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.record_courier_handover(p_courier_id uuid, p_orders jsonb, p_cash_amount numeric, p_note text, p_client_key uuid, p_session_user uuid)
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
                   AND (o.courier_id = p_courier_id
                        OR (o.courier_id IS NULL AND o.carrier_user_id IS NULL AND NOT o.is_pickup))) THEN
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
$function$
;

