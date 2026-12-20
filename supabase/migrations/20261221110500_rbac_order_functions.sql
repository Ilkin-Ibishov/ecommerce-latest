-- #539 F3 (rbac-v1.md §9.3, §4.3, Appendix B rows 9, 10, 13, 38, 46, 48, 60-62; S28, S41, S43): order functions
-- check permissions. Order work needs orders.manage (RB001 instead of OR015/DL037 for the role); the order overrides
-- of S28 need orders.cancel: cancel (RB001 instead of DL044/DL037), and as outcome branches that keep their codes:
-- address after dispatch (OR015), redeliver beyond the limit (DL033), move or cancel an order on its way (DL044).
-- The courier branch of record_delivery_attempt, the carrier and target eligibility, and the owner/staff labels
-- in the history stay by role.
-- Each body is copied from its latest definition (named per function); only the role checks change. Signatures,
-- SECURITY DEFINER/INVOKER, search_path and grants are unchanged (CREATE OR REPLACE keeps grants). A pure refusal is
-- now RB001 (403 missing_permission, from require_permission); outcome branches keep their codes. Every function that
-- checks a permission carries COMMENT 'perm:<expr>' (registry RPC_PERMISSIONS, §9.1). No rows change, so this applies
-- to an empty database and to one with data.
-- Rollback: supabase/rollbacks/20261221110500_rbac_order_functions.down.sql

-- cancel_order: source 20261220160100_cancel_on_the_way.sql.
CREATE OR REPLACE FUNCTION public.cancel_order(p_order uuid, p_actor uuid, p_reason text)
 RETURNS TABLE(old_status text, new_status text, delivery_fee_azn numeric, total_azn numeric, restocked_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_reason text := NULLIF(btrim(p_reason), '');
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  PERFORM public.require_permission(p_actor, ARRAY['orders.cancel']);
  IF EXISTS (SELECT 1 FROM public.orders AS o WHERE o.id = p_order AND o.status = 'delivery_failed'::public.order_status) THEN
    RAISE EXCEPTION 'An order after a failed attempt is cancelled with who caused it' USING ERRCODE = 'DL032';
  END IF;
  IF v_reason IS NULL OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'A cancel needs its reason, at most 500 characters' USING ERRCODE = 'DL039';
  END IF;
  PERFORM set_config('app.cancel_order', p_order::text, true);
  PERFORM set_config('app.cancel_reason', v_reason, true);
  RETURN QUERY SELECT * FROM public.set_order_status(p_order, 'cancelled'::public.order_status, p_actor, NULL);
  PERFORM set_config('app.cancel_order', '', true);
  PERFORM set_config('app.cancel_reason', '', true);
END;
$function$;
COMMENT ON FUNCTION public.cancel_order(uuid, uuid, text) IS 'perm:orders.cancel';

-- cancel_failed_delivery: source 20261220150100_delivery_attempt_functions.sql.
CREATE OR REPLACE FUNCTION public.cancel_failed_delivery(p_order uuid, p_fault text, p_actor uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_paid numeric;
  v_kept numeric;
  v_reason text := NULLIF(btrim(p_reason), '');
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  SELECT o.id, o.store_id, o.status, o.delivery_fee_azn INTO v_order FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;
  PERFORM public.require_permission(p_actor, ARRAY['orders.cancel']);
  IF v_order.status <> 'delivery_failed'::public.order_status THEN
    RAISE EXCEPTION 'Order % has no failed attempt', p_order USING ERRCODE = 'DL034';
  END IF;
  IF p_fault IS NULL OR p_fault NOT IN ('customer', 'shop') OR char_length(COALESCE(v_reason, '')) > 500 THEN
    RAISE EXCEPTION 'Say who caused it, the customer or the shop; a reason is at most 500 characters' USING ERRCODE = 'DL035';
  END IF;
  -- Q-11: what the customer paid by transfer; the fee is kept only when they caused it and only up to what they paid.
  SELECT m.paid_by_transfer INTO v_paid FROM public.order_marks AS m WHERE m.order_id = p_order;
  v_paid := COALESCE(v_paid, 0);
  v_kept := CASE WHEN p_fault = 'customer' THEN LEAST(COALESCE(v_order.delivery_fee_azn, 0), v_paid) ELSE 0 END;
  INSERT INTO public.order_failed_cancels (store_id, order_id, fault, paid_by_transfer, kept_fee, refund_due, reason, actor_id)
  VALUES (v_order.store_id, p_order, p_fault, v_paid, v_kept, v_paid - v_kept, v_reason, p_actor);
  PERFORM set_config('app.delivery_step_order', p_order::text, true);
  PERFORM public.set_order_status(p_order, 'cancelled'::public.order_status, p_actor, NULL);
  PERFORM set_config('app.delivery_step_order', '', true);
  RETURN jsonb_build_object('fault', p_fault, 'paid_by_transfer', v_paid, 'kept_fee', v_kept, 'refund_due', v_paid - v_kept);
END;
$function$;
COMMENT ON FUNCTION public.cancel_failed_delivery(uuid, text, uuid, text) IS 'perm:orders.cancel';

-- change_order_address: source 20261220100100_change_order_address.sql.
CREATE OR REPLACE FUNCTION public.change_order_address(p_order uuid, p_actor uuid, p_address jsonb, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_role text;
  v_old jsonb;
  v_new jsonb;
  v_reason text := NULLIF(btrim(p_reason), '');
  v_line text;
  v_lat numeric;
  v_lng numeric;
BEGIN
  IF p_actor IS NULL OR p_address IS NULL OR jsonb_typeof(p_address) <> 'object' THEN
    RAISE EXCEPTION 'An actor and an address object are required' USING ERRCODE = '22023';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  PERFORM public.assert_row_in_store('users', p_actor);
  SELECT u.role INTO v_role FROM public.users AS u WHERE u.id = p_actor;
  PERFORM public.require_permission(p_actor, ARRAY['orders.manage']);

  SELECT o.id, o.status, o.is_pickup, o.courier_id, o.delivery_address INTO v_order
  FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'OR012';
  END IF;
  IF v_order.status IN ('delivered'::public.order_status, 'refused_at_delivery'::public.order_status,
                        'cancelled'::public.order_status) THEN
    RAISE EXCEPTION 'Order % is finished', p_order USING ERRCODE = 'OR003';
  END IF;
  IF v_order.is_pickup THEN
    RAISE EXCEPTION 'A pickup order has no delivery address' USING ERRCODE = '22023';
  END IF;
  IF v_order.status IN ('shipped'::public.order_status, 'delivery_failed'::public.order_status) THEN
    IF NOT public.has_permission(p_actor, 'orders.cancel') THEN
      RAISE EXCEPTION 'After dispatch only the owner changes the address' USING ERRCODE = 'OR015';
    END IF;
    IF v_reason IS NULL THEN
      RAISE EXCEPTION 'A reason is required after dispatch' USING ERRCODE = 'OR016';
    END IF;
  END IF;

  IF p_address ? 'lat' OR p_address ? 'lng' THEN
    IF NOT (p_address ? 'lat' AND p_address ? 'lng') THEN
      RAISE EXCEPTION 'lat and lng go together' USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(p_address->'lat') = 'number' AND jsonb_typeof(p_address->'lng') = 'number' THEN
      v_lat := round((p_address->>'lat')::numeric, 6);
      v_lng := round((p_address->>'lng')::numeric, 6);
    ELSIF NOT (jsonb_typeof(p_address->'lat') = 'null' AND jsonb_typeof(p_address->'lng') = 'null') THEN
      RAISE EXCEPTION 'lat and lng go together' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_old := public.order_address_json(p_order);
  IF p_address ? 'delivery_address' THEN
    v_line := btrim(p_address->>'delivery_address');
    IF COALESCE(v_line, '') = '' THEN
      RAISE EXCEPTION 'delivery_address cannot be empty' USING ERRCODE = '22023';
    END IF;
    -- A changed text clears the old details and pin (trigger); they are set again below when the object names them.
    UPDATE public.orders AS o SET delivery_address = v_line WHERE o.id = p_order AND o.delivery_address IS DISTINCT FROM v_line;
  END IF;
  IF p_address ?| ARRAY['building', 'entrance', 'floor', 'apartment', 'landmark', 'lat'] THEN
  UPDATE public.orders AS o
  SET building = CASE WHEN p_address ? 'building' THEN NULLIF(btrim(p_address->>'building'), '') ELSE o.building END,
      entrance = CASE WHEN p_address ? 'entrance' THEN NULLIF(btrim(p_address->>'entrance'), '') ELSE o.entrance END,
      floor = CASE WHEN p_address ? 'floor' THEN NULLIF(btrim(p_address->>'floor'), '') ELSE o.floor END,
      apartment = CASE WHEN p_address ? 'apartment' THEN NULLIF(btrim(p_address->>'apartment'), '') ELSE o.apartment END,
      landmark = CASE WHEN p_address ? 'landmark' THEN NULLIF(btrim(p_address->>'landmark'), '') ELSE o.landmark END,
      delivery_lat = CASE WHEN p_address ? 'lat' THEN v_lat ELSE o.delivery_lat END,
      delivery_lng = CASE WHEN p_address ? 'lat' THEN v_lng ELSE o.delivery_lng END,
      address_source = CASE WHEN p_address ? 'lat' THEN (CASE WHEN v_lat IS NULL THEN 'text' ELSE 'pin' END)
                            ELSE o.address_source END,
      place_id = CASE WHEN p_address ? 'lat' THEN NULL ELSE o.place_id END
  WHERE o.id = p_order;
  END IF;
  v_new := public.order_address_json(p_order);

  IF v_new = v_old THEN
    RETURN jsonb_build_object('changed', false, 'courier_id', v_order.courier_id, 'notify_courier', false);
  END IF;
  UPDATE public.orders AS o SET address_changed_at = now() WHERE o.id = p_order;
  INSERT INTO public.order_address_changes (order_id, changed_by, kind, reason, old_value, new_value)
  VALUES (p_order, p_actor, CASE WHEN v_role = 'admin' THEN 'owner' ELSE 'staff' END, left(v_reason, 500), v_old, v_new);
  RETURN jsonb_build_object('changed', true, 'courier_id', v_order.courier_id,
    'notify_courier', v_order.courier_id IS NOT NULL);
END;
$function$;
COMMENT ON FUNCTION public.change_order_address(uuid, uuid, jsonb, text) IS 'perm:orders.manage';

-- reassign_courier_orders: source 20261220170000_reassign_courier_orders.sql.
CREATE OR REPLACE FUNCTION public.reassign_courier_orders(p_from uuid, p_to uuid, p_actor uuid, p_orders uuid[] DEFAULT NULL::uuid[], p_reason text DEFAULT NULL::text)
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
  PERFORM public.require_permission(p_actor, ARRAY['orders.manage']);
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
      IF NOT public.has_permission(p_actor, 'orders.cancel') THEN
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
COMMENT ON FUNCTION public.reassign_courier_orders(uuid, uuid, uuid, uuid[], text) IS 'perm:orders.manage';

-- record_delivery_attempt: source 20261220150100_delivery_attempt_functions.sql.
CREATE OR REPLACE FUNCTION public.record_delivery_attempt(p_order uuid, p_reason text, p_actor uuid, p_note text DEFAULT NULL::text, p_next_date date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_role text;
  v_no integer;
  v_note text := NULLIF(btrim(p_note), '');
  v_today date := (now() AT TIME ZONE 'Asia/Baku')::date;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  SELECT o.id, o.store_id, o.status, o.courier_id INTO v_order FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;
  SELECT u.role INTO v_role FROM public.users AS u WHERE u.id = p_actor AND u.store_id = v_order.store_id;
  -- The courier carrying the order, a seller or the owner. Another courier is told it is not their delivery.
  IF v_role = 'courier' THEN
    IF v_order.courier_id IS DISTINCT FROM p_actor THEN
      RAISE EXCEPTION 'Not your delivery: %', p_order USING ERRCODE = 'DL030';
    END IF;
  ELSE
    PERFORM public.require_permission(p_actor, ARRAY['orders.manage']);
  END IF;
  IF v_order.status <> 'shipped'::public.order_status THEN
    RAISE EXCEPTION 'Order % is not on its way', p_order USING ERRCODE = 'DL034';
  END IF;
  IF p_reason IS NULL OR p_reason NOT IN ('not_home', 'no_answer', 'wrong_address', 'customer_rescheduled', 'other')
     OR (p_reason = 'other' AND v_note IS NULL) OR char_length(COALESCE(v_note, '')) > 500 THEN
    RAISE EXCEPTION 'Choose a reason; "other" needs a note of at most 500 characters' USING ERRCODE = 'DL035';
  END IF;
  IF p_next_date IS NOT NULL AND (p_next_date < v_today OR p_next_date > v_today + 30) THEN
    RAISE EXCEPTION 'The next day is today or up to 30 days ahead' USING ERRCODE = 'DL036';
  END IF;
  SELECT COALESCE(max(a.attempt_no), 0) + 1 INTO v_no FROM public.order_delivery_attempts AS a WHERE a.order_id = p_order;
  INSERT INTO public.order_delivery_attempts (store_id, order_id, attempt_no, reason, note, next_delivery_date, actor_id)
  VALUES (v_order.store_id, p_order, v_no, p_reason, v_note, p_next_date, p_actor);
  UPDATE public.orders AS o SET next_delivery_date = p_next_date WHERE o.id = p_order;
  PERFORM set_config('app.delivery_step_order', p_order::text, true);
  PERFORM public.set_order_status(p_order, 'delivery_failed'::public.order_status, p_actor, NULL);
  PERFORM set_config('app.delivery_step_order', '', true);
  RETURN jsonb_build_object('attempt_no', v_no, 'max_attempts', public.delivery_max_attempts(v_order.store_id));
END;
$function$;
COMMENT ON FUNCTION public.record_delivery_attempt(uuid, text, uuid, text, date) IS 'perm:orders.manage';

-- redeliver_order: source 20261220150100_delivery_attempt_functions.sql.
CREATE OR REPLACE FUNCTION public.redeliver_order(p_order uuid, p_actor uuid, p_next_date date DEFAULT NULL::date)
 RETURNS TABLE(old_status text, new_status text, delivery_fee_azn numeric, total_azn numeric, restocked_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_role text;
  v_tries integer;
  v_today date := (now() AT TIME ZONE 'Asia/Baku')::date;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  SELECT o.id, o.store_id, o.status, o.delivery_kind INTO v_order FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;
  v_role := public.require_permission(p_actor, ARRAY['orders.manage']);
  IF v_order.status <> 'delivery_failed'::public.order_status THEN
    RAISE EXCEPTION 'Order % has no failed attempt to retry', p_order USING ERRCODE = 'DL034';
  END IF;
  -- BR-15: after the store's limit of attempts only the owner sends it again. Nothing cancels by itself.
  SELECT count(*) INTO v_tries FROM public.order_delivery_attempts AS a WHERE a.order_id = p_order;
  IF v_tries >= public.delivery_max_attempts(v_order.store_id) AND NOT public.has_permission(p_actor, 'orders.cancel') THEN
    RAISE EXCEPTION 'After % attempts only the owner sends the order again', v_tries USING ERRCODE = 'DL033';
  END IF;
  IF p_next_date IS NOT NULL AND (p_next_date < v_today OR p_next_date > v_today + 30) THEN
    RAISE EXCEPTION 'The next day is today or up to 30 days ahead' USING ERRCODE = 'DL036';
  END IF;
  UPDATE public.orders AS o
  SET next_delivery_date = COALESCE(p_next_date, o.next_delivery_date),
      carrier_name = CASE WHEN v_order.delivery_kind IN ('external', 'post') THEN NULL ELSE o.carrier_name END,
      tracking_ref = CASE WHEN v_order.delivery_kind IN ('external', 'post') THEN NULL ELSE o.tracking_ref END
  WHERE o.id = p_order;
  PERFORM set_config('app.delivery_step_order', p_order::text, true);
  RETURN QUERY SELECT * FROM public.set_order_status(p_order, 'ready_for_dispatch'::public.order_status, p_actor, NULL);
  PERFORM set_config('app.delivery_step_order', '', true);
END;
$function$;
COMMENT ON FUNCTION public.redeliver_order(uuid, uuid, date) IS 'perm:orders.manage';

-- set_order_status: source 20261220160100_cancel_on_the_way.sql.
CREATE OR REPLACE FUNCTION public.set_order_status(p_order uuid, p_status order_status, p_actor uuid, p_refused jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE(old_status text, new_status text, delivery_fee_azn numeric, total_azn numeric, restocked_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_old_status      public.order_status;
  v_delivery_fee    numeric(10,2);
  v_total           numeric(10,2);
  v_coupon_id       uuid;
  v_store_id        uuid;
  v_legacy          boolean;
  v_deleted_usages  integer := 0;
  v_allowed         boolean := false;
  v_restocked_count integer := 0;
  v_is_pickup       boolean;
  v_preparing_on    boolean;
  v_actor_role      text;
  v_reason          text;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required for order status change'
      USING ERRCODE = 'ST054';
  END IF;
  -- Stock audit AR-18: the order must belong to the caller's store before it is read or locked.
  PERFORM public.assert_row_in_store('orders', p_order);

  -- Lock the order row to serialize concurrent status changes, stock steps and coupon release.
  SELECT o.status, o.delivery_fee_azn, o.total_azn, o.coupon_id, o.store_id, o.stock_taken_at_placement, o.is_pickup
  INTO v_old_status, v_delivery_fee, v_total, v_coupon_id, v_store_id, v_legacy, v_is_pickup
  FROM public.orders AS o
  WHERE o.id = p_order
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order
      USING ERRCODE = 'ST050';
  END IF;

  -- #497: who cancels decides cancelled_by_role; an order on its way is cancelled only by the owner, with a reason.
  -- The reason applies only to the order cancel_order set it for.
  IF current_setting('app.cancel_order', true) IS NOT DISTINCT FROM p_order::text THEN
    v_reason := NULLIF(btrim(current_setting('app.cancel_reason', true)), '');
  END IF;
  SELECT u.role INTO v_actor_role FROM public.users AS u WHERE u.id = p_actor AND u.store_id = v_store_id;

  -- #493: the preparing step is the store's choice (store setting delivery_preparing_step, off by default).
  SELECT COALESCE(bool_or(ss.value = 'true'), false) INTO v_preparing_on
  FROM public.store_settings AS ss
  WHERE ss.store_id = v_store_id AND ss.key = 'delivery_preparing_step';

  -- Enforce the order status state machine (#493, docs/rules/04-orders.md §4). A pickup order goes from
  -- ready_for_dispatch straight to delivered and is never shipped; a delivery order is never delivered from
  -- ready_for_dispatch. A pickup order shipped before #493 still finishes from shipped.
  v_allowed := CASE v_old_status
    WHEN 'pending'::public.order_status THEN
      p_status IN ('phone_verified'::public.order_status, 'cancelled'::public.order_status)
    WHEN 'phone_verified'::public.order_status THEN
      p_status IN ('ready_for_dispatch'::public.order_status, 'cancelled'::public.order_status)
      OR (p_status = 'preparing'::public.order_status AND v_preparing_on)
    WHEN 'preparing'::public.order_status THEN
      p_status IN ('ready_for_dispatch'::public.order_status, 'cancelled'::public.order_status)
    WHEN 'ready_for_dispatch'::public.order_status THEN
      p_status = 'cancelled'::public.order_status
      OR (p_status = 'shipped'::public.order_status AND NOT v_is_pickup)
      OR (p_status = 'delivered'::public.order_status AND v_is_pickup)
    WHEN 'shipped'::public.order_status THEN
      p_status IN ('delivered'::public.order_status, 'refused_at_delivery'::public.order_status,
                   'cancelled'::public.order_status)
      OR (p_status = 'delivery_failed'::public.order_status AND NOT v_is_pickup)
    WHEN 'delivery_failed'::public.order_status THEN
      p_status IN ('ready_for_dispatch'::public.order_status, 'cancelled'::public.order_status)
    ELSE false
  END;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Invalid order status transition from % to %', v_old_status, p_status
      USING ERRCODE = 'ST052';
  END IF;

  IF p_status = 'cancelled'::public.order_status THEN
    IF v_old_status = 'shipped'::public.order_status AND NOT public.has_permission(p_actor, 'orders.cancel') THEN
      RAISE EXCEPTION 'Only the owner cancels an order on its way' USING ERRCODE = 'DL044';
    END IF;
    IF v_old_status = 'shipped'::public.order_status AND v_legacy THEN
      RAISE EXCEPTION 'An order placed before stock steps is refused at the door, not cancelled on its way'
        USING ERRCODE = 'DL045';
    END IF;
    -- #496: a cancel after a failed attempt keeps the owner's reason, or says whose fault it was.
    IF v_reason IS NULL AND v_old_status = 'delivery_failed'::public.order_status THEN
      SELECT COALESCE(NULLIF(btrim(c.reason), ''), 'Failed delivery: ' || c.fault) INTO v_reason
      FROM public.order_failed_cancels AS c WHERE c.order_id = p_order;
    END IF;
    IF (v_reason IS NULL AND v_old_status = 'shipped'::public.order_status) OR char_length(COALESCE(v_reason, '')) > 500 THEN
      RAISE EXCEPTION 'A cancel needs its reason, at most 500 characters' USING ERRCODE = 'DL039';
    END IF;
  END IF;

  IF p_status IN (
    'ready_for_dispatch'::public.order_status,
    'shipped'::public.order_status,
    'delivered'::public.order_status
  ) AND v_delivery_fee IS NULL THEN
    RAISE EXCEPTION 'Delivery fee must be set before moving order to %', p_status
      USING ERRCODE = 'ST053';
  END IF;

  IF p_refused IS NOT NULL AND p_status <> 'delivered'::public.order_status THEN
    RAISE EXCEPTION 'Refused lines are recorded only when the order is delivered'
      USING ERRCODE = 'ST071';
  END IF;

  UPDATE public.orders AS o
  SET status = p_status
  WHERE o.id = p_order
  RETURNING o.delivery_fee_azn, o.total_azn
  INTO v_delivery_fee, v_total;

  INSERT INTO public.order_status_history (
    store_id,
    order_id,
    old_status,
    new_status,
    changed_by
  ) VALUES (
    v_store_id,
    p_order,
    v_old_status::text,
    p_status::text,
    p_actor
  );

  IF p_status = 'cancelled'::public.order_status THEN
    INSERT INTO public.order_cancellations (store_id, order_id, reason, cancelled_by_role, actor_id)
    VALUES (v_store_id, p_order, v_reason,
            CASE WHEN v_actor_role IS NULL THEN 'system' WHEN v_actor_role = 'admin' THEN 'owner'
                 WHEN v_actor_role = 'customer' THEN 'customer' ELSE 'staff' END,
            CASE WHEN v_actor_role IS NOT NULL THEN p_actor END);
  END IF;

  -- Release coupon usage on cancellation only (idempotent via deleted row count).
  IF p_status = 'cancelled'::public.order_status AND v_coupon_id IS NOT NULL THEN
    DELETE FROM public.coupon_usages AS cu
    WHERE cu.order_id = p_order
      AND cu.coupon_id = v_coupon_id
      AND cu.store_id = v_store_id;
    GET DIAGNOSTICS v_deleted_usages = ROW_COUNT;

    IF v_deleted_usages > 0 THEN
      UPDATE public.coupons AS c
      SET used_count = GREATEST(0, c.used_count - v_deleted_usages)
      WHERE c.id = v_coupon_id
        AND c.store_id = v_store_id;
    END IF;
  END IF;

  -- Stock steps (design note §1), after the coupon release as the restock was before.
  IF v_legacy THEN
    IF p_status IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status) THEN
      v_restocked_count := public.restock_legacy_order(p_order, v_store_id, p_actor,
        CASE WHEN p_status = 'cancelled'::public.order_status THEN 'Order cancelled' ELSE 'Refused at delivery' END);
    END IF;
  ELSIF p_status = 'ready_for_dispatch'::public.order_status
        AND v_old_status <> 'delivery_failed'::public.order_status THEN
    -- A redelivery after a failed attempt takes no stock again: the goods left the shelf the first time.
    PERFORM public.assign_order_stock(p_order, v_store_id, p_actor);
  ELSIF p_status = 'cancelled'::public.order_status
        AND v_old_status IN ('pending'::public.order_status, 'phone_verified'::public.order_status,
                             'preparing'::public.order_status) THEN
    PERFORM public.release_order_holds(p_order, p_actor);
  ELSIF p_status IN ('cancelled'::public.order_status, 'refused_at_delivery'::public.order_status) THEN
    -- #497: a cancel on the way is like a refusal: the goods are out and come back to stock when the shop receives them.
    PERFORM public.record_courier_out(p_order, v_store_id, p_actor, NULL);
  END IF;
  IF p_status = 'delivered'::public.order_status AND p_refused IS NOT NULL THEN
    PERFORM public.record_courier_out(p_order, v_store_id, p_actor, p_refused);
  END IF;

  old_status := v_old_status::text;
  new_status := p_status::text;
  delivery_fee_azn := v_delivery_fee;
  total_azn := v_total;
  restocked_count := v_restocked_count;
  RETURN NEXT;
END;
$function$;
COMMENT ON FUNCTION public.set_order_status(uuid, order_status, uuid, jsonb) IS 'perm:orders.cancel';

-- set_pickup_order_delivered: source 20261219160300_order_status_v2_money_functions.sql.
CREATE OR REPLACE FUNCTION public.set_pickup_order_delivered(p_order uuid, p_method text, p_actor uuid)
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
  PERFORM public.require_permission(p_actor, ARRAY['orders.manage']);
  IF p_method IS NULL OR p_method NOT IN ('cash', 'card') THEN
    RAISE EXCEPTION 'The customer pays cash or card' USING ERRCODE = 'ST146';
  END IF;
  SELECT o.id, o.store_id, o.status, o.is_pickup INTO v_order FROM public.orders o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;
  -- #493: a pickup order is handed over from ready_for_dispatch; one shipped before #493 still from shipped.
  IF NOT v_order.is_pickup
     OR v_order.status NOT IN ('ready_for_dispatch'::public.order_status, 'shipped'::public.order_status) THEN
    RAISE EXCEPTION 'Order % is not a pickup order ready to hand over', p_order USING ERRCODE = 'ST146';
  END IF;
  SELECT m.to_collect INTO v_due FROM public.order_marks m WHERE m.order_id = p_order;
  IF COALESCE(v_due, 0) > 0 THEN
    INSERT INTO public.pickup_payments (store_id, order_id, method, amount, actor_id)
    VALUES (v_order.store_id, p_order, p_method, v_due, p_actor);
  END IF;
  RETURN QUERY SELECT * FROM public.set_order_status(p_order, 'delivered'::public.order_status, p_actor, NULL);
END;
$function$;
COMMENT ON FUNCTION public.set_pickup_order_delivered(uuid, text, uuid) IS 'perm:orders.manage';

-- set_self_delivered: source 20261219175400_self_delivery_review.sql.
CREATE OR REPLACE FUNCTION public.set_self_delivered(p_order uuid, p_method text, p_actor uuid, p_refused jsonb DEFAULT NULL::jsonb)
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
  PERFORM public.require_permission(p_actor, ARRAY['orders.manage']);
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
COMMENT ON FUNCTION public.set_self_delivered(uuid, text, uuid, jsonb) IS 'perm:orders.manage';
