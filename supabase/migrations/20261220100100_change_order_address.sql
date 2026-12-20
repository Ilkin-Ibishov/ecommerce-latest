-- #504 (spec 12.2 FR-21, FR-22): changing the delivery address after ordering, and the courier's pin fix. Both write
-- a row to order_address_changes with the address, details and pin before and after.
--   change_order_address(order, actor, address, reason): staff or owner until the order is shipped; once shipped (or
--     after a failed delivery) the owner only, with a reason (OR015 owner only, OR016 reason required). Finished
--     orders are refused (OR003) and so are pickup orders (22023); an unknown order is OR012. The address object may name delivery_address, the
--     five details and lat/lng (numbers to set a pin, null to clear it); a key it leaves out keeps its value. A new
--     text address without a pin clears the old pin and details (orders_clear_stale_details) unless the object sets
--     them again. Answers {changed, courier_id, notify_courier}; notify_courier is true when a courier already has
--     the order. The customer's address book is not touched.
--   courier_fix_pin(order, courier, lat, lng): the courier of an open delivery saves where the customer really is;
--     the order's pin becomes that point with source courier_fix. Not their order: DL030.
-- Functions only: no data changes.
CREATE FUNCTION public.order_address_json(p_order uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    'delivery_address', o.delivery_address, 'building', o.building, 'entrance', o.entrance, 'floor', o.floor,
    'apartment', o.apartment, 'landmark', o.landmark, 'lat', o.delivery_lat, 'lng', o.delivery_lng,
    'address_source', o.address_source)
  FROM public.orders AS o WHERE o.id = p_order;
$function$;
REVOKE ALL ON FUNCTION public.order_address_json(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.order_address_json(uuid) TO service_role;

CREATE FUNCTION public.change_order_address(p_order uuid, p_actor uuid, p_address jsonb, p_reason text DEFAULT NULL)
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
  IF v_role IS DISTINCT FROM 'admin' AND v_role IS DISTINCT FROM 'staff' THEN
    RAISE EXCEPTION 'Only staff or the owner change an address' USING ERRCODE = 'OR015';
  END IF;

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
    IF v_role <> 'admin' THEN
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
REVOKE ALL ON FUNCTION public.change_order_address(uuid, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_order_address(uuid, uuid, jsonb, text) TO service_role, store_api;

CREATE FUNCTION public.courier_fix_pin(p_order uuid, p_courier uuid, p_lat numeric, p_lng numeric)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_status public.order_status;
  v_old jsonb;
BEGIN
  PERFORM public.assert_row_in_store('orders', p_order);
  SELECT o.status INTO v_status FROM public.orders AS o WHERE o.id = p_order AND o.courier_id = p_courier FOR UPDATE;
  IF NOT FOUND OR p_courier IS NULL THEN
    RAISE EXCEPTION 'Not your delivery: %', p_order USING ERRCODE = 'DL030';
  END IF;
  IF v_status NOT IN ('ready_for_dispatch'::public.order_status, 'shipped'::public.order_status,
                      'delivery_failed'::public.order_status) THEN
    RAISE EXCEPTION 'Order % is finished', p_order USING ERRCODE = 'OR003';
  END IF;
  IF p_lat IS NULL OR p_lng IS NULL THEN
    RAISE EXCEPTION 'A point is required' USING ERRCODE = '22023';
  END IF;
  v_old := public.order_address_json(p_order);
  UPDATE public.orders AS o
  SET delivery_lat = round(p_lat, 6), delivery_lng = round(p_lng, 6), address_source = 'courier_fix', place_id = NULL
  WHERE o.id = p_order;
  INSERT INTO public.order_address_changes (order_id, changed_by, kind, old_value, new_value)
  VALUES (p_order, p_courier, 'courier', v_old, public.order_address_json(p_order));
END;
$function$;
REVOKE ALL ON FUNCTION public.courier_fix_pin(uuid, uuid, numeric, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.courier_fix_pin(uuid, uuid, numeric, numeric) TO service_role, store_api;
