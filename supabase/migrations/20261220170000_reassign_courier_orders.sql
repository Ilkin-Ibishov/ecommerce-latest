-- #498 (AU-04, FR-24): when a courier cannot come, the owner or a seller moves that person's orders to someone else in
-- one step. reassign_courier_orders(from, to, actor, orders, reason):
--   - with no list, every ready_for_dispatch order the person carries; with a list, exactly those orders, locked first
--     and checked under the lock (DL046 when the list is empty or one is not theirs or not ready or on its way);
--   - a ready order moves through assign_order_carrier, with its checks (who can deliver, self-delivery on, the courier's
--     cash debt limit);
--   - an order on its way (shipped) moves only when listed, only by the owner (DL044) and with a reason (DL047), since
--     the goods are with the first courier; the same checks apply (who can deliver, not pickup, not a service or post,
--     self-delivery on, debt limit). From then on the new carrier collects the cash and answers for the goods;
--   - each move writes an audit_log row on the order (reassign_order_carrier: from, to, status, reason).
-- Returns the number moved and their ids. One transaction: a refused order moves none.
CREATE FUNCTION public.reassign_courier_orders(p_from uuid, p_to uuid, p_actor uuid, p_orders uuid[] DEFAULT NULL,
                                               p_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
  v_actor_role text;
  v_to_role text;
  v_reason text := NULLIF(btrim(p_reason), '');
  v_order record;
  v_ids uuid[] := ARRAY[]::uuid[];
  v_limit numeric;
  v_debt numeric;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('users', p_from);
  PERFORM public.assert_row_in_store('users', p_to);
  PERFORM public.assert_row_in_store('users', p_actor);
  SELECT u.store_id, u.role INTO v_store, v_actor_role FROM public.users AS u WHERE u.id = p_actor;
  IF v_actor_role IS NULL OR v_actor_role NOT IN ('admin', 'staff') THEN
    RAISE EXCEPTION 'Only a seller or the owner moves orders between couriers' USING ERRCODE = 'DL037';
  END IF;
  IF p_from = p_to THEN
    RAISE EXCEPTION 'Choose someone else to take the orders' USING ERRCODE = 'DL046';
  END IF;
  IF char_length(COALESCE(v_reason, '')) > 500 THEN
    RAISE EXCEPTION 'A reason is at most 500 characters' USING ERRCODE = 'DL047';
  END IF;
  SELECT u.role INTO v_to_role FROM public.users AS u WHERE u.id = p_to AND u.store_id = v_store;

  -- A list is locked first, in id order as record_courier_handover locks, and checked under the lock, so an order
  -- delivered or moved meanwhile is refused, not moved.
  IF p_orders IS NOT NULL THEN
    PERFORM 1 FROM public.orders AS o WHERE o.id = ANY (p_orders) AND o.store_id = v_store ORDER BY o.id FOR UPDATE;
    IF cardinality(p_orders) = 0 OR (SELECT count(*) FROM public.orders AS o
        WHERE o.id = ANY (p_orders) AND o.store_id = v_store AND o.carrier_user_id = p_from
          AND o.status IN ('ready_for_dispatch'::public.order_status, 'shipped'::public.order_status))
       <> (SELECT count(DISTINCT l.id) FROM unnest(p_orders) AS l(id)) THEN
      RAISE EXCEPTION 'Every order on the list is one this person carries, ready or on its way' USING ERRCODE = 'DL046';
    END IF;
  END IF;

  FOR v_order IN
    SELECT o.id, o.status, o.courier_id, o.carrier_user_id, o.is_pickup, o.delivery_kind
    FROM public.orders AS o
    WHERE o.store_id = v_store AND o.carrier_user_id = p_from
      AND ((p_orders IS NULL AND o.status = 'ready_for_dispatch'::public.order_status)
           OR (p_orders IS NOT NULL AND o.id = ANY (p_orders)))
    ORDER BY o.id
    FOR UPDATE
  LOOP
    IF v_order.status = 'ready_for_dispatch'::public.order_status THEN
      PERFORM public.assign_order_carrier(v_order.id, p_to, p_actor);
    ELSIF v_order.status <> 'shipped'::public.order_status THEN
      RAISE EXCEPTION 'Order % is neither ready nor on its way', v_order.id USING ERRCODE = 'DL046';
    ELSE
      -- On its way: the owner, with a reason, and the checks assign_order_carrier makes for a new carrier.
      IF v_actor_role <> 'admin' THEN
        RAISE EXCEPTION 'Only the owner moves an order on its way' USING ERRCODE = 'DL044';
      END IF;
      IF v_reason IS NULL THEN
        RAISE EXCEPTION 'Moving an order on its way needs a reason' USING ERRCODE = 'DL047';
      END IF;
      IF v_order.is_pickup THEN
        RAISE EXCEPTION 'A pickup order takes no courier' USING ERRCODE = 'DL021';
      END IF;
      IF v_order.delivery_kind IN ('external', 'post') THEN
        RAISE EXCEPTION 'A service or the post carries this order, not a person' USING ERRCODE = 'DL026';
      END IF;
      IF v_to_role IS NULL OR v_to_role NOT IN ('courier', 'staff', 'admin') THEN
        RAISE EXCEPTION 'Not someone of this store who can deliver: %', p_to USING ERRCODE = 'DL020';
      END IF;
      IF v_to_role IN ('staff', 'admin') AND NOT public.self_delivery_enabled(v_store) THEN
        RAISE EXCEPTION 'This store has the owner and sellers delivering turned off' USING ERRCODE = 'DL027';
      END IF;
      IF v_to_role = 'courier' AND EXISTS (SELECT 1 FROM public.order_marks m WHERE m.order_id = v_order.id AND m.to_collect > 0) THEN
        SELECT s.courier_debt_limit INTO v_limit FROM public.counter_settings_effective(v_store) s;
        SELECT d.balance INTO v_debt FROM public.courier_cash_debts(v_store) d WHERE d.courier_id = p_to;
        IF COALESCE(v_debt, 0) > COALESCE(v_limit, 200) THEN
          RAISE EXCEPTION 'This courier owes % AZN, over the store''s limit of % AZN', v_debt, COALESCE(v_limit, 200)
            USING ERRCODE = 'ST145';
        END IF;
      END IF;
      UPDATE public.orders AS o
      SET carrier_user_id = p_to, courier_id = CASE WHEN v_to_role = 'courier' THEN p_to END
      WHERE o.id = v_order.id;
    END IF;
    INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
    VALUES (v_store, p_actor, 'reassign_order_carrier', 'order', v_order.id,
            jsonb_build_object('from', p_from, 'to', p_to, 'status', v_order.status::text, 'reason', v_reason));
    v_ids := v_ids || v_order.id;
  END LOOP;

  RETURN jsonb_build_object('moved', cardinality(v_ids), 'order_ids', to_jsonb(v_ids));
END;
$function$;

REVOKE ALL ON FUNCTION public.reassign_courier_orders(uuid, uuid, uuid, uuid[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reassign_courier_orders(uuid, uuid, uuid, uuid[], text) TO service_role, store_api;
