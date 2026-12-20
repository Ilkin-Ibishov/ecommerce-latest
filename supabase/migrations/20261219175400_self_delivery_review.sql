-- #494 review (PR #524): money and edge cases of self-delivery.
-- self_delivery_enabled: unset, the setting is on only in a store with no courier (spec Q-10, BR-11).
-- set_self_delivered: takes refused lines like a courier's delivery. The owner's money goes straight into the cash box
--   or card money; a seller's card payment too, but a seller's cash waits for a hand-over like a courier's (Q-12).
-- guard_pickup_payment (ST147): only an order the owner carried must record its payment when delivered; a seller's
--   unrecorded cash is settled in a hand-over. A service or post order with money to collect is not delivered (DL029).
-- courier_cash_debts, courier_orders_to_settle, record_courier_handover: a seller who carried orders is settled like a
--   courier; an order already paid at hand-over (pickup_payments) and service or post orders are never settled.
-- trg_users_courier_left: a courier or seller who leaves with an order on the way sends it back to ready_for_dispatch
--   with no carrier (E-08); when self-delivery turns on by itself the owner gets an inbox note (E-09, audit_log).
CREATE OR REPLACE FUNCTION public.self_delivery_enabled(p_store_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  -- #494 (BR-11, Q-10): the owner's setting when set; unset, on only while the store has no courier.
  SELECT COALESCE((SELECT ss.value = 'true' FROM public.store_settings AS ss
                   WHERE ss.store_id = p_store_id AND ss.key = 'delivery_self_delivery'),
                  NOT EXISTS (SELECT 1 FROM public.users AS u WHERE u.store_id = p_store_id AND u.role = 'courier'))
$function$;

DROP FUNCTION public.set_self_delivered(uuid, text, uuid);
CREATE FUNCTION public.set_self_delivered(p_order uuid, p_method text, p_actor uuid, p_refused jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE(old_status text, new_status text, delivery_fee_azn numeric, total_azn numeric, restocked_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_carrier_role text;
  v_refused_value numeric := 0;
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
  SELECT u.role INTO v_carrier_role FROM public.users AS u WHERE u.id = v_order.carrier_user_id;
  -- Refused lines lower what the customer pays, as on a courier's delivery (courier_order_due); set_order_status
  -- checks the lines and records them as coming back.
  IF p_refused IS NOT NULL AND jsonb_typeof(p_refused) = 'array' THEN
    SELECT COALESCE(sum(round(i.line_total * (e ->> 'quantity')::numeric / NULLIF(i.quantity, 0), 2)), 0)
    INTO v_refused_value
    FROM jsonb_array_elements(p_refused) AS e
    JOIN public.order_items AS i ON i.order_id = p_order AND i.id::text = e ->> 'item_id'
    WHERE jsonb_typeof(e -> 'quantity') = 'number';
  END IF;
  SELECT GREATEST(m.to_collect - v_refused_value, 0) INTO v_due FROM public.order_marks AS m WHERE m.order_id = p_order;
  -- BR-12, Q-12: the owner's money and a card payment go into the cash box or card money at once. A seller's cash is
  -- recorded nowhere yet: the seller hands it over like a courier, and a seller's hand-over waits for the owner.
  IF COALESCE(v_due, 0) > 0 AND (v_carrier_role = 'admin' OR p_method = 'card') THEN
    INSERT INTO public.pickup_payments (store_id, order_id, method, amount, actor_id)
    VALUES (v_order.store_id, p_order, p_method, v_due, p_actor);
  END IF;
  -- Refused lines may leave nothing to pay: guard_pickup_payment then reads this hand-over as recorded.
  PERFORM set_config('app.self_delivered_order', p_order::text, true);
  RETURN QUERY SELECT * FROM public.set_order_status(p_order, 'delivered'::public.order_status, p_actor, p_refused);
END;
$function$;

REVOKE ALL ON FUNCTION public.set_self_delivered(uuid, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_self_delivered(uuid, text, uuid, jsonb) TO service_role, store_api;

CREATE OR REPLACE FUNCTION public.guard_pickup_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  -- A pickup order, or an order the owner carried (#494), records how the customer paid when it is handed over. A
  -- seller's cash is settled later in a hand-over, like a courier's.
  IF (NEW.is_pickup
      OR (NEW.carrier_user_id IS NOT NULL AND NEW.courier_id IS NULL
          AND EXISTS (SELECT 1 FROM public.users AS u WHERE u.id = NEW.carrier_user_id AND u.role = 'admin')))
     AND NEW.status = 'delivered'::public.order_status AND OLD.status IS DISTINCT FROM NEW.status
     AND EXISTS (SELECT 1 FROM public.order_marks m WHERE m.order_id = NEW.id AND m.to_collect > 0)
     AND NOT EXISTS (SELECT 1 FROM public.pickup_payments p WHERE p.store_id = NEW.store_id AND p.order_id = NEW.id)
     AND current_setting('app.self_delivered_order', true) IS DISTINCT FROM NEW.id::text THEN
    RAISE EXCEPTION 'Record how the customer paid before handing the order over' USING ERRCODE = 'ST147';
  END IF;
  -- A service or post order takes no cash at the door (prepaid only, Q-01): nobody would record it.
  IF NEW.delivery_kind IN ('external', 'post')
     AND NEW.status = 'delivered'::public.order_status AND OLD.status IS DISTINCT FROM NEW.status
     AND EXISTS (SELECT 1 FROM public.order_marks m WHERE m.order_id = NEW.id AND m.to_collect > 0) THEN
    RAISE EXCEPTION 'A service or post order is delivered only once it is paid in full by transfer' USING ERRCODE = 'DL029';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.courier_cash_debts(p_store_id uuid)
 RETURNS TABLE(courier_id uuid, full_name text, phone text, shortfall_total numeric, debt_paid_total numeric, written_off_total numeric, balance numeric, handovers_waiting integer)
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
  WHERE u.store_id = p_store_id AND p_store_id = public.default_store_id()
    -- #494 (Q-12): a seller who carried orders themselves is settled like a courier.
    AND (u.role = 'courier'
         OR (u.role = 'staff' AND EXISTS (SELECT 1 FROM public.orders AS o
                                          WHERE o.store_id = u.store_id AND o.carrier_user_id = u.id
                                            AND o.courier_id IS NULL)))
$function$;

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
  PERFORM public.cash_box_role(p_session_user, ARRAY['admin', 'staff']);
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
  v_role_of text;
BEGIN
  v_role := public.cash_box_role(p_session_user, ARRAY['admin', 'staff']);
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

CREATE OR REPLACE FUNCTION public.trg_users_courier_left()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  -- #494 (E-08): an order on the way with someone who leaves (a courier or a seller) goes back to ready_for_dispatch,
  -- with no one carrying it, for the owner to give to someone else. The goods already left the shelf.
  IF (OLD.role = 'courier' AND NEW.role IS DISTINCT FROM 'courier') OR (OLD.role = 'staff' AND NEW.role IS DISTINCT FROM 'staff') THEN
    INSERT INTO public.order_status_history (store_id, order_id, old_status, new_status, changed_by)
    SELECT o.store_id, o.id, 'shipped', 'ready_for_dispatch', NULL
    FROM public.orders AS o
    WHERE o.store_id = NEW.store_id AND o.status = 'shipped'::public.order_status
      AND (o.courier_id = NEW.id OR o.carrier_user_id = NEW.id);
    UPDATE public.orders AS o
    SET status = 'ready_for_dispatch'::public.order_status, courier_id = NULL, carrier_user_id = NULL
    WHERE o.store_id = NEW.store_id AND o.status = 'shipped'::public.order_status
      AND (o.courier_id = NEW.id OR o.carrier_user_id = NEW.id);
  END IF;
  IF OLD.role = 'courier' AND NEW.role IS DISTINCT FROM 'courier' THEN
    -- trg_orders_carrier_sync takes the courier off as the carrier too.
    UPDATE public.orders AS o SET courier_id = NULL
    WHERE o.store_id = NEW.store_id AND o.courier_id = NEW.id
      AND o.status IN ('ready_for_dispatch'::public.order_status, 'shipped'::public.order_status,
                       'delivery_failed'::public.order_status);
    -- #494 (E-09): the store's last courier is gone and own-courier orders wait for someone to carry them, so the owner
    -- and sellers may carry them: a self-delivery switch the owner had turned off turns back on.
    IF NOT EXISTS (SELECT 1 FROM public.users AS u
                   WHERE u.store_id = NEW.store_id AND u.role = 'courier' AND u.id <> NEW.id)
       AND EXISTS (SELECT 1 FROM public.orders AS o
                   WHERE o.store_id = NEW.store_id AND o.delivery_kind = 'own_courier' AND o.carrier_user_id IS NULL
                     AND o.status NOT IN ('delivered'::public.order_status, 'refused_at_delivery'::public.order_status,
                                          'cancelled'::public.order_status)) THEN
      UPDATE public.store_settings AS ss SET value = 'true', updated_at = now()
      WHERE ss.store_id = NEW.store_id AND ss.key = 'delivery_self_delivery' AND ss.value <> 'true';
      -- The owner hears of it in the inbox (E-09): the switch was off and turned on, or it was unset (on now that the
      -- store has no courier).
      INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
      VALUES (NEW.store_id, NULL, 'self_delivery_auto_on', 'user', NEW.id,
              jsonb_build_object('waiting_orders', (SELECT count(*) FROM public.orders AS o
                WHERE o.store_id = NEW.store_id AND o.delivery_kind = 'own_courier' AND o.carrier_user_id IS NULL
                  AND o.status NOT IN ('delivered'::public.order_status, 'refused_at_delivery'::public.order_status,
                                       'cancelled'::public.order_status))));
    END IF;
  END IF;
  -- #494: a seller who leaves the team leaves the open orders they carry (not yet on the way), for the owner.
  IF OLD.role = 'staff' AND NEW.role IS DISTINCT FROM 'staff' THEN
    UPDATE public.orders AS o SET carrier_user_id = NULL
    WHERE o.store_id = NEW.store_id AND o.carrier_user_id = NEW.id
      AND o.status IN ('ready_for_dispatch'::public.order_status, 'shipped'::public.order_status,
                       'delivery_failed'::public.order_status);
  END IF;
  RETURN NEW;
END;
$function$;
