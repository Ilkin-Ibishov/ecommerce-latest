-- #501 (spec FR-20, BR-17, BR-18, BR-21): the placement functions' address object also links the order to the
-- customer's address book. Source: 20261219140100_apply_order_address.sql; same signature, SECURITY DEFINER,
-- search_path and grants (service_role only). New keys:
--   customer_address_id: the saved address the customer picked; the order keeps its id and the address is marked
--     as just used. An id that is not the customer's (or was deleted meanwhile) is ignored.
--   save (boolean), label, city, gift (boolean): for a newly typed address, save it to the book. Only an online order
--     of a signed-in customer saves. The same text in the same city (or a saved one with no city) is not saved again:
--     that saved address takes the order's details and city and is marked as just used. A new address becomes the
--     default when the account has none, except a gift address (BR-21). An account with 10 addresses saves nothing
--     more, and a blank address is not saved; the order goes through either way. The order's own copy is what gets
--     saved, so the book and the order agree.
-- Function only: no data changes.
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
BEGIN
  IF p_address IS NULL OR jsonb_typeof(p_address) <> 'object' THEN
    RETURN;
  END IF;
  UPDATE public.orders AS o
  SET building = NULLIF(btrim(p_address->>'building'), ''),
      entrance = NULLIF(btrim(p_address->>'entrance'), ''),
      floor = NULLIF(btrim(p_address->>'floor'), ''),
      apartment = NULLIF(btrim(p_address->>'apartment'), ''),
      landmark = NULLIF(btrim(p_address->>'landmark'), '')
  WHERE o.id = p_order
  RETURNING o.store_id, o.user_id, o.source, o.delivery_address, o.building, o.entrance, o.floor, o.apartment, o.landmark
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
        apartment = v_order.apartment, landmark = v_order.landmark
    WHERE a.id = (SELECT b.id FROM public.customer_addresses AS b
                  WHERE b.store_id = v_order.store_id AND b.user_id = v_order.user_id
                    AND lower(regexp_replace(btrim(b.address_line), '\s+', ' ', 'g'))
                        = lower(regexp_replace(btrim(v_order.delivery_address), '\s+', ' ', 'g'))
                    AND (b.city IS NULL OR b.city IS NOT DISTINCT FROM v_city)
                  ORDER BY b.last_used_at DESC, b.id LIMIT 1)
    RETURNING a.id INTO v_book;
    IF v_book IS NULL THEN
      SELECT count(*) INTO v_count FROM public.customer_addresses AS a
      WHERE a.store_id = v_order.store_id AND a.user_id = v_order.user_id;
      IF v_count < 10 THEN
        INSERT INTO public.customer_addresses (
          store_id, user_id, label, city, address_line, building, entrance, floor, apartment, landmark, is_gift, is_default
        ) VALUES (
          v_order.store_id, v_order.user_id, NULLIF(btrim(left(p_address->>'label', 40)), ''), v_city,
          left(btrim(v_order.delivery_address), 500), v_order.building, v_order.entrance, v_order.floor,
          v_order.apartment, v_order.landmark, COALESCE((p_address->>'gift')::boolean, false),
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
