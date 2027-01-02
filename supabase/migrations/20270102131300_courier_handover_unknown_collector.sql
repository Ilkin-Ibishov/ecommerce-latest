-- #959 (docs/design-notes/earn-02.md): unhanded cash stays with the carrier at delivery.
-- record_courier_handover: latest body from 20270102130900.
-- A carrier change whose first old_user_id is null recorded no collector, so the previous
-- courier_id or carrier_user_id match stays and the cash can still be handed over.
-- Signature, security and grants stay.
-- Applies to an empty database and to one with rows: function only.
-- Rollback: supabase/rollbacks/20270102131300_courier_handover_unknown_collector.down.sql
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
                   AND (
                     CASE WHEN EXISTS (
                       SELECT 1 FROM public.sale_attribution_changes c
                       WHERE c.store_id = o.store_id AND c.entity_type = 'order'
                         AND c.entity_id = o.id AND c.field = 'carrier'
                     ) AND (
                       SELECT c.old_user_id FROM public.sale_attribution_changes c
                       WHERE c.store_id = o.store_id AND c.entity_type = 'order'
                         AND c.entity_id = o.id AND c.field = 'carrier'
                       ORDER BY c.changed_at, c.id LIMIT 1
                     ) IS NOT NULL THEN p_courier_id = (
                       SELECT c.old_user_id FROM public.sale_attribution_changes c
                       WHERE c.store_id = o.store_id AND c.entity_type = 'order'
                         AND c.entity_id = o.id AND c.field = 'carrier'
                       ORDER BY c.changed_at, c.id LIMIT 1
                     )
                     ELSE (o.courier_id = p_courier_id OR o.carrier_user_id = p_courier_id
                        OR (v_role_of = 'courier' AND o.courier_id IS NULL AND o.carrier_user_id IS NULL AND NOT o.is_pickup))
                     END
                   )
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
