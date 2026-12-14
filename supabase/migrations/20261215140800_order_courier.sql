-- S10 (docs/archive/design-notes/s10-delivery.md §3; rules §1, §4; roles note §2, §4): who carries an order.
--   guard_order_courier (trigger): a courier written to an order must be a courier of its store (DL020); an order placed with a delivery method that is not pickup reaches
--     courier_assigned only with a courier (DL023). Orders placed before S10 (no method) and pickup orders ("ready")
--     need none. The method name is checked, not its id, so a deleted method still counts.
--   assign_order_courier(order, courier, actor): owner or seller (checked by the API). The courier must have the
--     courier role in the order's store (DL020); a pickup order takes no courier (DL021). On a phone_verified order the
--     courier is saved and set_order_status moves it to courier_assigned with S4's stock steps and S9's "confirm
--     again" guard, all in one transaction; on a courier_assigned order the courier is changed; otherwise DL022.
--   courier_set_order_status(order, courier, status, refused): the courier's own steps: shipped, delivered (with
--     refused lines) or refused_at_delivery, only on an order assigned to them (DL030), through set_order_status.
--   set_order_courier_note(order, courier, note): the courier's note on their own order (DL030 otherwise).
--   users role trigger: a user who stops being a courier is cleared from their courier_assigned and shipped orders,
--     which go back to the owner's list without a courier (rules §1).
-- Lock order: the order row first, as set_order_status. Functions and triggers only: no data changes.
CREATE FUNCTION public.guard_order_courier()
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
  IF NEW.status = 'courier_assigned'::public.order_status
     AND OLD.status IS DISTINCT FROM NEW.status
     AND NEW.delivery_method_name IS NOT NULL
     AND NOT NEW.is_pickup
     AND NEW.courier_id IS NULL THEN
    RAISE EXCEPTION 'Choose a courier for this delivery' USING ERRCODE = 'DL023';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_order_courier() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_orders_courier_guard
  BEFORE UPDATE OF status, courier_id ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_order_courier();

CREATE FUNCTION public.assign_order_courier(p_order uuid, p_courier uuid, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_role text;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'Actor id is required' USING ERRCODE = 'ST054';
  END IF;
  PERFORM public.assert_row_in_store('orders', p_order);
  PERFORM public.assert_row_in_store('users', p_courier);
  PERFORM public.assert_row_in_store('users', p_actor);

  SELECT o.store_id, o.status, o.courier_id, o.is_pickup INTO v_order
  FROM public.orders AS o WHERE o.id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;

  SELECT u.role INTO v_role FROM public.users AS u WHERE u.id = p_courier AND u.store_id = v_order.store_id;
  IF v_role IS DISTINCT FROM 'courier' THEN
    RAISE EXCEPTION 'Not a courier of this store: %', p_courier USING ERRCODE = 'DL020';
  END IF;
  IF v_order.is_pickup THEN
    RAISE EXCEPTION 'A pickup order takes no courier' USING ERRCODE = 'DL021';
  END IF;

  IF v_order.status = 'phone_verified'::public.order_status THEN
    UPDATE public.orders AS o SET courier_id = p_courier WHERE o.id = p_order;
    PERFORM 1 FROM public.set_order_status(p_order, 'courier_assigned'::public.order_status, p_actor, NULL);
  ELSIF v_order.status = 'courier_assigned'::public.order_status THEN
    UPDATE public.orders AS o SET courier_id = p_courier
    WHERE o.id = p_order AND o.courier_id IS DISTINCT FROM p_courier;
  ELSE
    RAISE EXCEPTION 'Order % is % and its courier cannot be set', p_order, v_order.status USING ERRCODE = 'DL022';
  END IF;

  RETURN jsonb_build_object(
    'old_status', v_order.status::text,
    'new_status', 'courier_assigned',
    'old_courier_id', v_order.courier_id,
    'courier_id', p_courier
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.assign_order_courier(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_order_courier(uuid, uuid, uuid) TO service_role, store_api;

CREATE FUNCTION public.courier_set_order_status(
  p_order uuid,
  p_courier uuid,
  p_status public.order_status,
  p_refused jsonb DEFAULT NULL
)
RETURNS TABLE(old_status text, new_status text, delivery_fee_azn numeric, total_azn numeric, restocked_count integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  PERFORM public.assert_row_in_store('orders', p_order);
  PERFORM 1 FROM public.orders AS o WHERE o.id = p_order AND o.courier_id = p_courier FOR UPDATE;
  IF NOT FOUND OR p_courier IS NULL THEN
    RAISE EXCEPTION 'Not your delivery: %', p_order USING ERRCODE = 'DL030';
  END IF;
  IF p_status NOT IN ('shipped'::public.order_status, 'delivered'::public.order_status,
                      'refused_at_delivery'::public.order_status) THEN
    RAISE EXCEPTION 'A courier cannot move an order to %', p_status USING ERRCODE = 'DL030';
  END IF;
  RETURN QUERY SELECT s.old_status, s.new_status, s.delivery_fee_azn, s.total_azn, s.restocked_count
  FROM public.set_order_status(p_order, p_status, p_courier, p_refused) AS s;
END;
$function$;

REVOKE ALL ON FUNCTION public.courier_set_order_status(uuid, uuid, public.order_status, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.courier_set_order_status(uuid, uuid, public.order_status, jsonb)
  TO service_role, store_api;

CREATE FUNCTION public.set_order_courier_note(p_order uuid, p_courier uuid, p_note text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  PERFORM public.assert_row_in_store('orders', p_order);
  IF p_note IS NOT NULL AND char_length(p_note) > 500 THEN
    RAISE EXCEPTION 'A note is up to 500 characters' USING ERRCODE = '22023';
  END IF;
  UPDATE public.orders AS o SET courier_note = NULLIF(btrim(p_note), '')
  WHERE o.id = p_order AND o.courier_id = p_courier AND p_courier IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not your delivery: %', p_order USING ERRCODE = 'DL030';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_order_courier_note(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_order_courier_note(uuid, uuid, text) TO service_role, store_api;

CREATE FUNCTION public.trg_users_courier_left()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF OLD.role = 'courier' AND NEW.role IS DISTINCT FROM 'courier' THEN
    UPDATE public.orders AS o SET courier_id = NULL
    WHERE o.store_id = NEW.store_id AND o.courier_id = NEW.id
      AND o.status IN ('courier_assigned'::public.order_status, 'shipped'::public.order_status);
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_users_courier_left() FROM PUBLIC, anon, authenticated, store_api;

CREATE TRIGGER trg_users_courier_left
  AFTER UPDATE OF role ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.trg_users_courier_left();
