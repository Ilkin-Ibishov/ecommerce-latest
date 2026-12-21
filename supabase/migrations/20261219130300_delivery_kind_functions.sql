-- #492 (docs/design-notes/delivery-v2-phase-1.md §3.2, §3.4): the three delivery writes learn the method's kind.
--   apply_order_delivery: copies kind onto the order as delivery_kind, beside the name and pickup flag.
--   save_delivery_method: takes kind and default_carrier_name. is_pickup alone still works for one release (an edit
--     keeps the method's kind unless is_pickup contradicts it; a new method is pickup or own_courier); both given and disagreeing, an unknown kind, or a default carrier on a method that is not external
--     or post is refused (DL040).
--   add_delivery_preset: the three city methods are own_courier, "Mağazadan götürmə" is pickup.
-- Latest definitions: apply_order_delivery in 20261215140300_order_delivery_functions.sql, the other two in
-- 20261215140400_save_delivery_method.sql. Signatures, SECURITY DEFINER and grants are kept. Functions only.
CREATE OR REPLACE FUNCTION public.apply_order_delivery(p_order uuid, p_city text, p_method uuid)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order record;
  v_method record;
  v_fee numeric;
BEGIN
  SELECT o.store_id, o.status, o.subtotal_azn, o.discount_azn INTO v_order
  FROM public.orders AS o WHERE o.id = p_order;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order USING ERRCODE = 'ST050';
  END IF;
  IF v_order.status NOT IN ('pending'::public.order_status, 'phone_verified'::public.order_status) THEN
    RAISE EXCEPTION 'The delivery can only change before a courier is assigned' USING ERRCODE = 'OR001';
  END IF;
  IF p_city IS NULL OR NOT public.is_delivery_city(p_city) THEN
    RAISE EXCEPTION 'Unknown city: %', p_city USING ERRCODE = 'DL001';
  END IF;

  SELECT m.id, m.name, m.price, m.free_over, m.reach_all, m.is_pickup, m.kind INTO v_method
  FROM public.delivery_methods AS m
  WHERE m.id = p_method AND m.store_id = v_order.store_id AND m.is_active;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery method not available: %', p_method USING ERRCODE = 'DL002';
  END IF;
  IF NOT v_method.reach_all AND NOT EXISTS (
       SELECT 1 FROM public.delivery_method_cities AS dc WHERE dc.method_id = v_method.id AND dc.city = p_city) THEN
    RAISE EXCEPTION 'Delivery method % does not reach %', v_method.name, p_city USING ERRCODE = 'DL003';
  END IF;

  v_fee := public.delivery_fee_for(v_method.price, v_method.free_over,
                                   v_order.subtotal_azn - COALESCE(v_order.discount_azn, 0));
  UPDATE public.orders AS o
  SET city = p_city,
      delivery_method_id = v_method.id,
      delivery_method_name = v_method.name,
      is_pickup = v_method.is_pickup,
      delivery_kind = v_method.kind,
      delivery_fee_azn = v_fee
  WHERE o.id = p_order;
  RETURN v_fee;
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_order_delivery(uuid, text, uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.apply_order_delivery(uuid, text, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.save_delivery_method(p_data jsonb, p_id uuid DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_id uuid := p_id;
  v_name text := btrim(p_data->>'name');
  v_price numeric;
  v_free numeric;
  v_min integer;
  v_max integer;
  v_reach_all boolean := COALESCE((p_data->>'reach_all')::boolean, true);
  v_pickup_in boolean := (p_data->>'is_pickup')::boolean;
  v_kind text := NULLIF(btrim(p_data->>'kind'), '');
  v_carrier text := NULLIF(btrim(p_data->>'default_carrier_name'), '');
  v_pickup boolean;
  v_active boolean := COALESCE((p_data->>'is_active')::boolean, true);
  v_position integer := (p_data->>'position')::integer;
  v_cities text[];
BEGIN
  IF v_store IS NULL THEN
    RAISE EXCEPTION 'No store for this request' USING ERRCODE = '42501';
  END IF;
  BEGIN
    v_price := round((p_data->>'price')::numeric, 2);
    v_free := round(NULLIF(p_data->>'free_over', '')::numeric, 2);
    v_min := (p_data->>'eta_min_days')::integer;
    v_max := (p_data->>'eta_max_days')::integer;
    SELECT COALESCE(array_agg(DISTINCT btrim(c)), ARRAY[]::text[]) INTO v_cities
    FROM jsonb_array_elements_text(COALESCE(p_data->'cities', '[]'::jsonb)) AS c;
  EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range OR invalid_parameter_value
            OR datatype_mismatch OR data_exception THEN
    RAISE EXCEPTION 'Delivery method has a value of the wrong kind' USING ERRCODE = 'DL040';
  END;

  IF v_name IS NULL OR char_length(v_name) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'name is required (up to 60 characters)' USING ERRCODE = 'DL040';
  END IF;
  IF v_price IS NULL OR v_price < 0 OR v_price > 99999999 THEN
    RAISE EXCEPTION 'price must be 0 or more' USING ERRCODE = 'DL040';
  END IF;
  IF v_free IS NOT NULL AND (v_free <= 0 OR v_free > 99999999) THEN
    RAISE EXCEPTION 'free_over must be above 0' USING ERRCODE = 'DL040';
  END IF;
  IF (v_min IS NULL) <> (v_max IS NULL)
     OR (v_min IS NOT NULL AND (v_min NOT BETWEEN 0 AND 60 OR v_max NOT BETWEEN 0 AND 60 OR v_max < v_min)) THEN
    RAISE EXCEPTION 'days: both or neither, 0 to 60, latest not before earliest' USING ERRCODE = 'DL040';
  END IF;
  -- #492: kind is the source; is_pickup alone (an older screen) still works and implies pickup or own_courier.
  -- An edit that sends no kind keeps the method's kind unless its is_pickup says otherwise.
  IF v_kind IS NULL AND v_id IS NOT NULL THEN
    SELECT m.kind INTO v_kind FROM public.delivery_methods AS m WHERE m.id = v_id AND m.store_id = v_store;
    IF v_kind IS NOT NULL AND v_pickup_in IS NOT NULL AND v_pickup_in <> (v_kind = 'pickup') THEN
      v_kind := NULL;
    END IF;
  END IF;
  IF v_kind IS NULL THEN
    v_kind := CASE WHEN COALESCE(v_pickup_in, false) THEN 'pickup' ELSE 'own_courier' END;
  ELSIF v_kind NOT IN ('own_courier', 'external', 'post', 'pickup') THEN
    RAISE EXCEPTION 'kind must be own_courier, external, post or pickup' USING ERRCODE = 'DL040';
  ELSIF v_pickup_in IS NOT NULL AND v_pickup_in <> (v_kind = 'pickup') THEN
    RAISE EXCEPTION 'is_pickup does not match kind' USING ERRCODE = 'DL040';
  END IF;
  v_pickup := (v_kind = 'pickup');
  IF v_carrier IS NOT NULL AND (v_kind NOT IN ('external', 'post') OR char_length(v_carrier) > 60) THEN
    RAISE EXCEPTION 'a default carrier (up to 60 characters) is only for external and post methods' USING ERRCODE = 'DL040';
  END IF;
  IF NOT v_reach_all AND cardinality(v_cities) = 0 THEN
    RAISE EXCEPTION 'choose at least one city' USING ERRCODE = 'DL040';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(v_cities) AS c(name)
             WHERE NOT public.is_delivery_city(c.name)) THEN
    RAISE EXCEPTION 'unknown city' USING ERRCODE = 'DL040';
  END IF;
  IF v_reach_all THEN
    v_cities := ARRAY[]::text[];
  END IF;

  IF v_id IS NULL THEN
    IF v_position IS NULL THEN
      SELECT COALESCE(max(m.position) + 1, 0) INTO v_position FROM public.delivery_methods AS m WHERE m.store_id = v_store;
    END IF;
    INSERT INTO public.delivery_methods (store_id, name, price, free_over, eta_min_days, eta_max_days, reach_all,
                                         is_pickup, kind, default_carrier_name, is_active, position)
    VALUES (v_store, v_name, v_price, v_free, v_min, v_max, v_reach_all, v_pickup, v_kind, v_carrier, v_active,
            v_position)
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.delivery_methods AS m
    SET name = v_name, price = v_price, free_over = v_free, eta_min_days = v_min, eta_max_days = v_max,
        reach_all = v_reach_all, is_pickup = v_pickup, kind = v_kind, default_carrier_name = v_carrier,
        is_active = v_active,
        position = COALESCE(v_position, m.position)
    WHERE m.id = v_id AND m.store_id = v_store;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Delivery method not found: %', v_id USING ERRCODE = 'DL042';
    END IF;
    DELETE FROM public.delivery_method_cities AS dc WHERE dc.method_id = v_id;
  END IF;

  INSERT INTO public.delivery_method_cities (store_id, method_id, city)
  SELECT v_store, v_id, c.name FROM unnest(v_cities) AS c(name);
  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.save_delivery_method(jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_delivery_method(jsonb, uuid) TO service_role, store_api;

CREATE OR REPLACE FUNCTION public.add_delivery_preset()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.default_store_id();
  v_id uuid;
BEGIN
  IF v_store IS NULL THEN
    RAISE EXCEPTION 'No store for this request' USING ERRCODE = '42501';
  END IF;
  -- One preset per store even when two requests race: the store row is the lock.
  PERFORM 1 FROM public.stores AS s WHERE s.id = v_store FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.delivery_methods AS m WHERE m.store_id = v_store) THEN
    RAISE EXCEPTION 'The store already has delivery methods' USING ERRCODE = 'DL041';
  END IF;

  INSERT INTO public.delivery_methods (store_id, name, price, free_over, eta_min_days, eta_max_days, reach_all, kind, position)
  VALUES (v_store, 'Bakı daxili', 5, 150, 1, 1, false, 'own_courier', 0) RETURNING id INTO v_id;
  INSERT INTO public.delivery_method_cities (store_id, method_id, city) VALUES (v_store, v_id, 'Bakı');

  INSERT INTO public.delivery_methods (store_id, name, price, free_over, eta_min_days, eta_max_days, reach_all, kind, position)
  VALUES (v_store, 'Sumqayıt və Abşeron', 7, 150, 1, 2, false, 'own_courier', 1) RETURNING id INTO v_id;
  INSERT INTO public.delivery_method_cities (store_id, method_id, city)
  SELECT v_store, v_id, c.name FROM public.delivery_cities() AS c
  WHERE c.name IN ('Sumqayıt', 'Abşeron (Xırdalan)', 'Xızı');

  INSERT INTO public.delivery_methods (store_id, name, price, free_over, eta_min_days, eta_max_days, reach_all, kind, position)
  VALUES (v_store, 'Rayonlara', 10, 200, 2, 4, false, 'own_courier', 2) RETURNING id INTO v_id;
  INSERT INTO public.delivery_method_cities (store_id, method_id, city)
  SELECT v_store, v_id, c.name FROM public.delivery_cities() AS c
  WHERE c.name NOT IN ('Bakı', 'Sumqayıt', 'Abşeron (Xırdalan)', 'Xızı');

  INSERT INTO public.delivery_methods (store_id, name, price, free_over, reach_all, is_pickup, kind, position)
  VALUES (v_store, 'Mağazadan götürmə', 0, NULL, true, true, 'pickup', 3);
  RETURN 4;
END;
$function$;

REVOKE ALL ON FUNCTION public.add_delivery_preset() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_delivery_preset() TO service_role, store_api;
