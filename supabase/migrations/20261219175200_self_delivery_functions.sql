-- #494 (FR-02, FR-04, BR-11, E-09): the owner or a seller can carry an own-courier order.
-- self_delivery_enabled: on unless the owner turned the store setting delivery_self_delivery off.
-- assign_order_carrier: a courier (debt limit as before), or the owner or a seller while self-delivery is on (DL027);
--   not for pickup (DL021) or a service or post method (DL026). From phone_verified or preparing the order becomes
--   ready_for_dispatch with its stock steps; on a ready or failed order the carrier may change.
-- assign_order_courier: same signature and answer, now a courier-only front for assign_order_carrier.
-- guard_order_courier: DL023 moves from ready_for_dispatch to shipped and applies to own-courier orders (and orders with
--   no method in a store with couriers, as before); a carrier written to the row must be someone who can deliver.
-- trg_users_courier_left: as before, plus E-09 (the last courier leaves while own-courier orders wait: a self-delivery
--   switch turned off turns back on) and a seller who leaves the team leaves the open orders they carry.
-- Latest definitions: 20261219160200_order_status_v2_courier_functions.sql. Same signatures, security and grants.
CREATE FUNCTION public.self_delivery_enabled(p_store_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  -- #494 (BR-11): the owner and sellers may carry own-courier orders unless the owner turned it off.
  SELECT COALESCE((SELECT ss.value <> 'false' FROM public.store_settings AS ss
                   WHERE ss.store_id = p_store_id AND ss.key = 'delivery_self_delivery'), true)
$function$;

REVOKE ALL ON FUNCTION public.self_delivery_enabled(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.self_delivery_enabled(uuid) TO service_role;

CREATE FUNCTION public.assign_order_carrier(p_order uuid, p_carrier uuid, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_role text;
  v_limit numeric;
  v_debt numeric;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  PERFORM public.assert_row_in_store('users', p_carrier);
  PERFORM public.assert_row_in_store('users', p_actor);

  SELECT o.store_id, o.status, o.courier_id, o.carrier_user_id, o.is_pickup, o.delivery_kind INTO v_order
  FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;

  SELECT u.role INTO v_role FROM public.users AS u WHERE u.id = p_carrier AND u.store_id = v_order.store_id;
  IF v_role IS NULL OR v_role NOT IN ('courier', 'staff', 'admin') THEN
    RAISE EXCEPTION 'Not someone of this store who can deliver: %', p_carrier USING ERRCODE = 'DL020';
  END IF;
  IF v_order.is_pickup THEN
    RAISE EXCEPTION 'A pickup order takes no courier' USING ERRCODE = 'DL021';
  END IF;
  IF v_order.delivery_kind IN ('external', 'post') THEN
    RAISE EXCEPTION 'A service or the post carries this order, not a person' USING ERRCODE = 'DL026';
  END IF;
  -- BR-11: the owner or a seller carries an order only while the store allows it (on unless the owner turned it off).
  IF v_role IN ('staff', 'admin') AND NOT public.self_delivery_enabled(v_order.store_id) THEN
    RAISE EXCEPTION 'This store has the owner and sellers delivering turned off' USING ERRCODE = 'DL027';
  END IF;

  -- S7 (#345): a courier whose cash debt is over the store's limit gets no new order with cash to collect. Couriers
  -- only (#494): the owner's and a seller's cash goes to the cash box when they record the delivery.
  IF v_role = 'courier' AND p_carrier IS DISTINCT FROM v_order.courier_id
     AND EXISTS (SELECT 1 FROM public.order_marks m WHERE m.order_id = p_order AND m.to_collect > 0) THEN
    SELECT s.courier_debt_limit INTO v_limit FROM public.counter_settings_effective(v_order.store_id) s;
    SELECT d.balance INTO v_debt FROM public.courier_cash_debts(v_order.store_id) d WHERE d.courier_id = p_carrier;
    IF COALESCE(v_debt, 0) > COALESCE(v_limit, 200) THEN
      RAISE EXCEPTION 'This courier owes % AZN, over the store''s limit of % AZN', v_debt, COALESCE(v_limit, 200)
        USING ERRCODE = 'ST145';
    END IF;
  END IF;

  -- Choosing who carries a confirmed order also makes it ready to go out, with its stock steps (as assigning a
  -- courier did). On a ready order, and before a redelivery, the carrier may change.
  IF v_order.status IN ('phone_verified'::public.order_status, 'preparing'::public.order_status) THEN
    UPDATE public.orders AS o
    SET carrier_user_id = p_carrier, courier_id = CASE WHEN v_role = 'courier' THEN p_carrier END
    WHERE o.id = p_order;
    PERFORM 1 FROM public.set_order_status(p_order, 'ready_for_dispatch'::public.order_status, p_actor, NULL);
  ELSIF v_order.status IN ('ready_for_dispatch'::public.order_status, 'delivery_failed'::public.order_status) THEN
    UPDATE public.orders AS o
    SET carrier_user_id = p_carrier, courier_id = CASE WHEN v_role = 'courier' THEN p_carrier END
    WHERE o.id = p_order AND o.carrier_user_id IS DISTINCT FROM p_carrier;
  ELSE
    RAISE EXCEPTION 'Order % is % and its courier cannot be set', p_order, v_order.status USING ERRCODE = 'DL022';
  END IF;

  RETURN jsonb_build_object(
    'old_status', v_order.status::text,
    'new_status', CASE WHEN v_order.status = 'delivery_failed'::public.order_status
                       THEN 'delivery_failed' ELSE 'ready_for_dispatch' END,
    'old_carrier_id', v_order.carrier_user_id,
    'old_courier_id', v_order.courier_id,
    'carrier_id', p_carrier,
    'carrier_role', v_role
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.assign_order_carrier(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_order_carrier(uuid, uuid, uuid) TO service_role, store_api;

CREATE OR REPLACE FUNCTION public.assign_order_courier(p_order uuid, p_courier uuid, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_result jsonb;
BEGIN
  -- #494: a courier only, as before; assign_order_carrier does the work and also takes the owner or a seller.
  PERFORM public.assert_row_in_store('users', p_courier);
  IF EXISTS (SELECT 1 FROM public.orders AS o WHERE o.id = p_order)
     AND NOT EXISTS (SELECT 1 FROM public.users AS u JOIN public.orders AS o ON o.store_id = u.store_id
                     WHERE u.id = p_courier AND o.id = p_order AND u.role = 'courier') THEN
    RAISE EXCEPTION 'Not a courier of this store: %', p_courier USING ERRCODE = 'DL020';
  END IF;
  v_result := public.assign_order_carrier(p_order, p_courier, p_actor);
  RETURN jsonb_build_object(
    'old_status', v_result ->> 'old_status',
    'new_status', v_result ->> 'new_status',
    'old_courier_id', v_result -> 'old_courier_id',
    'courier_id', p_courier
  );
END;
$function$
;

CREATE OR REPLACE FUNCTION public.guard_order_courier()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  -- A courier written straight to the row (the owner's own table access) must still be a courier of this store.
  IF NEW.courier_id IS NOT NULL AND NEW.courier_id IS DISTINCT FROM OLD.courier_id
     AND NOT EXISTS (SELECT 1 FROM public.users AS u
                     WHERE u.id = NEW.courier_id AND u.store_id = NEW.store_id AND u.role = 'courier') THEN
    RAISE EXCEPTION 'Not a courier of this store: %', NEW.courier_id USING ERRCODE = 'DL020';
  END IF;
  -- #494: whoever carries the order is a courier, a seller or the owner of this store.
  IF NEW.carrier_user_id IS NOT NULL AND NEW.carrier_user_id IS DISTINCT FROM OLD.carrier_user_id
     AND NOT EXISTS (SELECT 1 FROM public.users AS u
                     WHERE u.id = NEW.carrier_user_id AND u.store_id = NEW.store_id
                       AND u.role IN ('courier', 'staff', 'admin')) THEN
    RAISE EXCEPTION 'Not someone of this store who can deliver: %', NEW.carrier_user_id USING ERRCODE = 'DL020';
  END IF;
  -- #494 (FR-04): an own-courier order needs the person who carries it only when it goes on the way (shipped). An order
  -- with no method needs one too when the store has a courier, as before. External, post and pickup orders need none.
  IF NEW.status = 'shipped'::public.order_status
     AND OLD.status IS DISTINCT FROM NEW.status
     AND NOT NEW.is_pickup
     AND NEW.carrier_user_id IS NULL
     AND (NEW.delivery_kind = 'own_courier'
          OR (NEW.delivery_kind IS NULL
              AND EXISTS (SELECT 1 FROM public.users AS u WHERE u.store_id = NEW.store_id AND u.role = 'courier'))) THEN
    RAISE EXCEPTION 'Choose who delivers this order' USING ERRCODE = 'DL023';
  END IF;
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.trg_users_courier_left()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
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
    END IF;
  END IF;
  -- #494: a seller who leaves the team leaves the open orders they carry, for the owner to give to someone else.
  IF OLD.role = 'staff' AND NEW.role IS DISTINCT FROM 'staff' THEN
    UPDATE public.orders AS o SET carrier_user_id = NULL
    WHERE o.store_id = NEW.store_id AND o.carrier_user_id = NEW.id
      AND o.status IN ('ready_for_dispatch'::public.order_status, 'shipped'::public.order_status,
                       'delivery_failed'::public.order_status);
  END IF;
  RETURN NEW;
END;
$function$
;

