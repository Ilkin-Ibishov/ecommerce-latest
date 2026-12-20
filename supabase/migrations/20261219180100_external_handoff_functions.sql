-- #495 (FR-03, BR-13, BR-14, Q-01, E-10): a service or post order is handed over with its service, tracking and cost.
-- guard_order_courier: on shipped, a service or post order needs the service named (DL024), a post order its tracking
--   number (DL025), and nothing left to collect: prepaid by transfer only for now (DL029). Latest definition:
--   20261219170200_self_delivery_functions.sql.
-- hand_order_to_carrier: records the service (the method's default when none is named), tracking and cost and moves
--   the order to shipped in one transaction; only for service and post orders (DL031).
-- delivery_service_cost: what the shop paid services in a period (order_carrier_handoffs), for the margin report.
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
  -- #495 (FR-03, BR-13, Q-01): a service or post order goes on the way only with the service named, a post order also
  -- with its tracking number, and only once it is paid in full by transfer (no cash through a service yet).
  IF NEW.status = 'shipped'::public.order_status
     AND OLD.status IS DISTINCT FROM NEW.status
     AND NEW.delivery_kind IN ('external', 'post') THEN
    IF NULLIF(btrim(NEW.carrier_name), '') IS NULL THEN
      RAISE EXCEPTION 'Name the service or post office that takes this order' USING ERRCODE = 'DL024';
    END IF;
    IF NEW.delivery_kind = 'post' AND NULLIF(btrim(NEW.tracking_ref), '') IS NULL THEN
      RAISE EXCEPTION 'A post order needs its tracking number' USING ERRCODE = 'DL025';
    END IF;
    IF EXISTS (SELECT 1 FROM public.order_marks AS m WHERE m.order_id = NEW.id AND m.to_collect > 0) THEN
      RAISE EXCEPTION 'A service or post order goes out only once it is paid in full by transfer' USING ERRCODE = 'DL029';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$
;

CREATE FUNCTION public.hand_order_to_carrier(p_order uuid, p_actor uuid, p_carrier_name text DEFAULT NULL, p_tracking_ref text DEFAULT NULL, p_cost numeric DEFAULT NULL)
RETURNS TABLE(old_status text, new_status text, delivery_fee_azn numeric, total_azn numeric, restocked_count integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_name text;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  SELECT o.id, o.delivery_kind, o.delivery_method_id INTO v_order
  FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;
  IF v_order.delivery_kind IS NULL OR v_order.delivery_kind NOT IN ('external', 'post') THEN
    RAISE EXCEPTION 'Only a service or post order is handed over this way' USING ERRCODE = 'DL031';
  END IF;
  IF p_cost IS NOT NULL AND (p_cost < 0 OR p_cost <> round(p_cost, 2) OR p_cost > 99999999) THEN
    RAISE EXCEPTION 'What the shop pays the service is 0 or more, in qəpik' USING ERRCODE = '22023';
  END IF;
  -- The method's default service (for example Wolt) when the seller names none.
  v_name := COALESCE(NULLIF(btrim(p_carrier_name), ''),
    (SELECT dm.default_carrier_name FROM public.delivery_methods AS dm WHERE dm.id = v_order.delivery_method_id));
  UPDATE public.orders AS o
  SET carrier_name = v_name, tracking_ref = NULLIF(btrim(p_tracking_ref), '')
  WHERE o.id = p_order;
  RETURN QUERY SELECT * FROM public.set_order_status(p_order, 'shipped'::public.order_status, p_actor, NULL);
  -- Each hand-over is its own row: a redelivery after a failed attempt keeps the earlier trip and its cost.
  INSERT INTO public.order_carrier_handoffs (store_id, order_id, carrier_name, tracking_ref, cost_azn, actor_id)
  SELECT o.store_id, o.id, o.carrier_name, o.tracking_ref, p_cost, p_actor FROM public.orders AS o WHERE o.id = p_order;
END;
$function$;

REVOKE ALL ON FUNCTION public.hand_order_to_carrier(uuid, uuid, text, text, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hand_order_to_carrier(uuid, uuid, text, text, numeric) TO service_role, store_api;

CREATE FUNCTION public.delivery_service_cost(p_start_date timestamp with time zone, p_end_date timestamp with time zone)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  -- #495 (BR-14): what the shop paid services for hand-overs in the period, each trip counted once in the period it
  -- happened, kept apart from the delivery fee the customer pays. Always the shop's cost, whatever happened to the
  -- order (Q-11).
  SELECT COALESCE(sum(h.cost_azn), 0)::numeric(12,2)
  FROM public.order_carrier_handoffs AS h
  WHERE h.store_id = public.default_store_id() AND h.cost_azn IS NOT NULL
    AND h.created_at >= p_start_date AND h.created_at < p_end_date
$function$;

REVOKE ALL ON FUNCTION public.delivery_service_cost(timestamp with time zone, timestamp with time zone) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delivery_service_cost(timestamp with time zone, timestamp with time zone) TO service_role, store_api;
