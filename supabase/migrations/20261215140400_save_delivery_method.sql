-- S10 (docs/archive/design-notes/s10-delivery.md §3, rules §4): the owner's writes to delivery methods, validated here so a
-- refused input changes nothing (DL040).
--   save_delivery_method(p_data, p_id): p_data holds the whole method: name, price, free_over, eta_min_days,
--     eta_max_days, reach_all, is_pickup, is_active, position and cities (an array of names from delivery_cities()).
--     Inserts when p_id is null (position defaults to the end of the list), otherwise updates the method of the
--     request's store (DL042 when there is none). The cities are replaced in the same step; "only chosen cities"
--     needs at least one, and a whole-country method keeps none. Returns the method id.
--   add_delivery_preset(): the ready-made set of categories-and-delivery-methods.md §1, only on a store with no
--     method (DL041): Bakı daxili 5 AZN free over 150, 1 day; Sumqayıt və Abşeron 7 AZN free over 150, 1-2 days;
--     Rayonlara 10 AZN free over 200, 2-4 days, the other 69 cities; Mağazadan götürmə, free, whole country, pickup.
-- Owner only is checked by the API; both run for store_api and service_role. Functions only: no data changes.
CREATE FUNCTION public.save_delivery_method(p_data jsonb, p_id uuid DEFAULT NULL)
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
  v_pickup boolean := COALESCE((p_data->>'is_pickup')::boolean, false);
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
                                         is_pickup, is_active, position)
    VALUES (v_store, v_name, v_price, v_free, v_min, v_max, v_reach_all, v_pickup, v_active, v_position)
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.delivery_methods AS m
    SET name = v_name, price = v_price, free_over = v_free, eta_min_days = v_min, eta_max_days = v_max,
        reach_all = v_reach_all, is_pickup = v_pickup, is_active = v_active,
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

CREATE FUNCTION public.add_delivery_preset()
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

  INSERT INTO public.delivery_methods (store_id, name, price, free_over, eta_min_days, eta_max_days, reach_all, position)
  VALUES (v_store, 'Bakı daxili', 5, 150, 1, 1, false, 0) RETURNING id INTO v_id;
  INSERT INTO public.delivery_method_cities (store_id, method_id, city) VALUES (v_store, v_id, 'Bakı');

  INSERT INTO public.delivery_methods (store_id, name, price, free_over, eta_min_days, eta_max_days, reach_all, position)
  VALUES (v_store, 'Sumqayıt və Abşeron', 7, 150, 1, 2, false, 1) RETURNING id INTO v_id;
  INSERT INTO public.delivery_method_cities (store_id, method_id, city)
  SELECT v_store, v_id, c.name FROM public.delivery_cities() AS c
  WHERE c.name IN ('Sumqayıt', 'Abşeron (Xırdalan)', 'Xızı');

  INSERT INTO public.delivery_methods (store_id, name, price, free_over, eta_min_days, eta_max_days, reach_all, position)
  VALUES (v_store, 'Rayonlara', 10, 200, 2, 4, false, 2) RETURNING id INTO v_id;
  INSERT INTO public.delivery_method_cities (store_id, method_id, city)
  SELECT v_store, v_id, c.name FROM public.delivery_cities() AS c
  WHERE c.name NOT IN ('Bakı', 'Sumqayıt', 'Abşeron (Xırdalan)', 'Xızı');

  INSERT INTO public.delivery_methods (store_id, name, price, free_over, reach_all, is_pickup, position)
  VALUES (v_store, 'Mağazadan götürmə', 0, NULL, true, true, 3);
  RETURN 4;
END;
$function$;

REVOKE ALL ON FUNCTION public.add_delivery_preset() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_delivery_preset() TO service_role, store_api;
