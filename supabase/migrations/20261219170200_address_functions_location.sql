-- #502 (docs/design-notes/delivery-v2-phase-2.md §2.3, spec FR-17, 9.3, BR-18): the address object also carries the
-- pin: lat and lng (JSON numbers, both or neither, rounded to 6 places), address_source (autocomplete or pin) and
-- place_id (kept only for a picked suggestion). Sources: 20261219150300_apply_order_address_book.sql,
-- 20261219150200_customer_address_functions.sql and 20261219140300_orders_clear_stale_details.sql; same signatures,
-- SECURITY DEFINER, search_path and grants.
--   apply_order_address: copies the pin onto the order (no pin: address_source text), saves it with a new saved
--     address, and treats the same text in the same city as a different address when both pins are more than 50 m
--     apart (a flat-earth distance, exact enough at this scale). A matched saved address takes the order's pin.
--   save_customer_address: takes lat and lng; an edit changes them only when it names them.
--   orders_clear_stale_details: an address change or a move to pickup also clears the pin.
-- Functions only: no data changes.
CREATE OR REPLACE FUNCTION public.apply_order_address(p_order uuid, p_address jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_book uuid;
  v_city text;
  v_count integer;
  v_lat numeric;
  v_lng numeric;
BEGIN
  IF p_address IS NULL OR jsonb_typeof(p_address) <> 'object' THEN
    RETURN;
  END IF;
  -- #502: the confirmed pin, both coordinates or neither; the table CHECKs keep it inside Azerbaijan.
  IF jsonb_typeof(p_address->'lat') = 'number' AND jsonb_typeof(p_address->'lng') = 'number' THEN
    v_lat := round((p_address->>'lat')::numeric, 6);
    v_lng := round((p_address->>'lng')::numeric, 6);
  END IF;
  UPDATE public.orders AS o
  SET building = NULLIF(btrim(p_address->>'building'), ''),
      entrance = NULLIF(btrim(p_address->>'entrance'), ''),
      floor = NULLIF(btrim(p_address->>'floor'), ''),
      apartment = NULLIF(btrim(p_address->>'apartment'), ''),
      landmark = NULLIF(btrim(p_address->>'landmark'), ''),
      delivery_lat = v_lat,
      delivery_lng = v_lng,
      address_source = CASE WHEN v_lat IS NULL THEN 'text'
                            WHEN p_address->>'address_source' = 'autocomplete' THEN 'autocomplete'
                            ELSE 'pin' END,
      place_id = CASE WHEN v_lat IS NOT NULL AND p_address->>'address_source' = 'autocomplete'
                      THEN NULLIF(btrim(left(p_address->>'place_id', 300)), '') END
  WHERE o.id = p_order
  RETURNING o.store_id, o.user_id, o.source, o.delivery_address, o.building, o.entrance, o.floor, o.apartment, o.landmark,
    o.delivery_lat, o.delivery_lng
  INTO v_order;

  -- #501: the address book, for an online order of a signed-in customer only.
  IF v_order.user_id IS NULL OR v_order.source <> 'online' THEN
    RETURN;
  END IF;

  IF p_address->>'customer_address_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    UPDATE public.customer_addresses AS a SET last_used_at = now()
    WHERE a.id = (p_address->>'customer_address_id')::uuid
      AND a.store_id = v_order.store_id AND a.user_id = v_order.user_id
    RETURNING a.id INTO v_book;
  ELSIF COALESCE((p_address->>'save')::boolean, false) AND btrim(v_order.delivery_address) <> '' THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('customer_addresses:' || v_order.user_id::text, 0));
    v_city := NULLIF(btrim(p_address->>'city'), '');
    IF v_city IS NOT NULL AND NOT public.is_delivery_city(v_city) THEN
      v_city := NULL;
    END IF;
    UPDATE public.customer_addresses AS a
    SET last_used_at = now(), updated_at = now(), city = COALESCE(a.city, v_city),
        building = v_order.building, entrance = v_order.entrance, floor = v_order.floor,
        apartment = v_order.apartment, landmark = v_order.landmark,
        lat = COALESCE(v_order.delivery_lat, a.lat), lng = COALESCE(v_order.delivery_lng, a.lng)
    WHERE a.id = (SELECT b.id FROM public.customer_addresses AS b
                  WHERE b.store_id = v_order.store_id AND b.user_id = v_order.user_id
                    AND lower(regexp_replace(btrim(b.address_line), '\s+', ' ', 'g'))
                        = lower(regexp_replace(btrim(v_order.delivery_address), '\s+', ' ', 'g'))
                    AND (b.city IS NULL OR b.city IS NOT DISTINCT FROM v_city)
                    -- #502: two pins more than 50 m apart are two places, even with the same text.
                    AND (b.lat IS NULL OR v_order.delivery_lat IS NULL
                         OR 111320 * sqrt(power(b.lat - v_order.delivery_lat, 2)
                              + power((b.lng - v_order.delivery_lng) * cos(radians(b.lat)), 2)) <= 50)
                  ORDER BY b.last_used_at DESC, b.id LIMIT 1)
    RETURNING a.id INTO v_book;
    IF v_book IS NULL THEN
      SELECT count(*) INTO v_count FROM public.customer_addresses AS a
      WHERE a.store_id = v_order.store_id AND a.user_id = v_order.user_id;
      IF v_count < 10 THEN
        INSERT INTO public.customer_addresses (
          store_id, user_id, label, city, address_line, building, entrance, floor, apartment, landmark, lat, lng, is_gift,
          is_default
        ) VALUES (
          v_order.store_id, v_order.user_id, NULLIF(btrim(left(p_address->>'label', 40)), ''), v_city,
          left(btrim(v_order.delivery_address), 500), v_order.building, v_order.entrance, v_order.floor,
          v_order.apartment, v_order.landmark, v_order.delivery_lat, v_order.delivery_lng, COALESCE((p_address->>'gift')::boolean, false),
          NOT COALESCE((p_address->>'gift')::boolean, false)
            AND NOT EXISTS (SELECT 1 FROM public.customer_addresses AS d
                            WHERE d.store_id = v_order.store_id AND d.user_id = v_order.user_id AND d.is_default)
        ) RETURNING id INTO v_book;
      END IF;
    END IF;
  END IF;

  IF v_book IS NOT NULL THEN
    UPDATE public.orders AS o SET customer_address_id = v_book WHERE o.id = p_order;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.save_customer_address(p_user uuid, p_data jsonb, p_id uuid DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
  v_id uuid;
  v_count integer;
BEGIN
  IF p_user IS NULL OR p_data IS NULL OR jsonb_typeof(p_data) <> 'object' THEN
    RAISE EXCEPTION 'A user and an address object are required' USING ERRCODE = '22023';
  END IF;
  PERFORM public.assert_row_in_store('users', p_user);
  SELECT u.store_id INTO v_store FROM public.users AS u WHERE u.id = p_user;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('customer_addresses:' || p_user::text, 0));

  IF p_id IS NULL THEN
    SELECT count(*) INTO v_count FROM public.customer_addresses AS a WHERE a.store_id = v_store AND a.user_id = p_user;
    IF v_count >= 10 THEN
      RAISE EXCEPTION 'An account keeps at most 10 addresses' USING ERRCODE = 'CA001';
    END IF;
    INSERT INTO public.customer_addresses (
      store_id, user_id, label, city, address_line, building, entrance, floor, apartment, landmark, lat, lng, is_default
    ) VALUES (
      v_store, p_user, NULLIF(btrim(p_data->>'label'), ''), NULLIF(btrim(p_data->>'city'), ''),
      btrim(p_data->>'address_line'), NULLIF(btrim(p_data->>'building'), ''), NULLIF(btrim(p_data->>'entrance'), ''),
      NULLIF(btrim(p_data->>'floor'), ''), NULLIF(btrim(p_data->>'apartment'), ''), NULLIF(btrim(p_data->>'landmark'), ''),
      round((p_data->>'lat')::numeric, 6), round((p_data->>'lng')::numeric, 6),
      NOT EXISTS (SELECT 1 FROM public.customer_addresses AS d
                  WHERE d.store_id = v_store AND d.user_id = p_user AND d.is_default)
    ) RETURNING id INTO v_id;
  ELSE
    UPDATE public.customer_addresses AS a
    SET label = CASE WHEN p_data ? 'label' THEN NULLIF(btrim(p_data->>'label'), '') ELSE a.label END,
        city = CASE WHEN p_data ? 'city' THEN NULLIF(btrim(p_data->>'city'), '') ELSE a.city END,
        address_line = CASE WHEN p_data ? 'address_line' THEN btrim(p_data->>'address_line') ELSE a.address_line END,
        building = CASE WHEN p_data ? 'building' THEN NULLIF(btrim(p_data->>'building'), '') ELSE a.building END,
        entrance = CASE WHEN p_data ? 'entrance' THEN NULLIF(btrim(p_data->>'entrance'), '') ELSE a.entrance END,
        floor = CASE WHEN p_data ? 'floor' THEN NULLIF(btrim(p_data->>'floor'), '') ELSE a.floor END,
        apartment = CASE WHEN p_data ? 'apartment' THEN NULLIF(btrim(p_data->>'apartment'), '') ELSE a.apartment END,
        landmark = CASE WHEN p_data ? 'landmark' THEN NULLIF(btrim(p_data->>'landmark'), '') ELSE a.landmark END,
        lat = CASE WHEN p_data ? 'lat' THEN round((p_data->>'lat')::numeric, 6) ELSE a.lat END,
        lng = CASE WHEN p_data ? 'lng' THEN round((p_data->>'lng')::numeric, 6) ELSE a.lng END,
        updated_at = now()
    WHERE a.id = p_id AND a.store_id = v_store AND a.user_id = p_user
    RETURNING a.id INTO v_id;
    IF v_id IS NULL THEN
      RAISE EXCEPTION 'Address not found' USING ERRCODE = 'CA002';
    END IF;
  END IF;

  IF COALESCE((p_data->>'is_default')::boolean, false) THEN
    PERFORM public.set_default_customer_address(p_user, v_id);
  END IF;
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.orders_clear_stale_details()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.delivery_address IS DISTINCT FROM OLD.delivery_address OR (NEW.is_pickup AND NOT OLD.is_pickup) THEN
    NEW.building := NULL;
    NEW.entrance := NULL;
    NEW.floor := NULL;
    NEW.apartment := NULL;
    NEW.landmark := NULL;
    NEW.delivery_lat := NULL;
    NEW.delivery_lng := NULL;
    NEW.address_source := CASE WHEN NEW.is_pickup THEN NULL ELSE 'text' END;
    NEW.place_id := NULL;
  END IF;
  RETURN NEW;
END;
$function$;
