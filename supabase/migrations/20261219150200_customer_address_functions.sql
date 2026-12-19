-- #501 (spec 7.2, FR-20, E-19): the address book's writes, called by the API for the signed-in customer (p_user).
--   save_customer_address(user, data, id): adds an address (p_id NULL) or edits one of the user's. At most 10 per
--     account (CA001); an address becomes the default when the account has none; data.is_default = true makes it the
--     default. An edit changes only the keys data names. Text is trimmed and an empty optional value is stored as
--     NULL; the table CHECKs refuse what is too long (23514).
--   set_default_customer_address(user, id): one default per account; a gift address is never the default (CA003).
--   delete_customer_address(user, id): deleting the default promotes the most recently used non-gift address (E-19). Orders keep
--     their own copy, so they do not change (E-18).
-- An id that is not the user's answers CA002 (not found). The calls of one account are serialized by an advisory lock.
-- Functions only: no data changes.
CREATE FUNCTION public.set_default_customer_address(p_user uuid, p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
BEGIN
  PERFORM public.assert_row_in_store('users', p_user);
  SELECT u.store_id INTO v_store FROM public.users AS u WHERE u.id = p_user;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('customer_addresses:' || p_user::text, 0));
  IF NOT EXISTS (SELECT 1 FROM public.customer_addresses AS a
                 WHERE a.id = p_id AND a.store_id = v_store AND a.user_id = p_user) THEN
    RAISE EXCEPTION 'Address not found' USING ERRCODE = 'CA002';
  END IF;
  IF EXISTS (SELECT 1 FROM public.customer_addresses AS a WHERE a.id = p_id AND a.is_gift) THEN
    RAISE EXCEPTION 'A gift address is never the default' USING ERRCODE = 'CA003';
  END IF;
  UPDATE public.customer_addresses AS a SET is_default = false, updated_at = now()
  WHERE a.store_id = v_store AND a.user_id = p_user AND a.is_default AND a.id <> p_id;
  UPDATE public.customer_addresses AS a SET is_default = true, updated_at = now()
  WHERE a.id = p_id AND NOT a.is_default;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_default_customer_address(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_default_customer_address(uuid, uuid) TO service_role, store_api;

CREATE FUNCTION public.save_customer_address(p_user uuid, p_data jsonb, p_id uuid DEFAULT NULL)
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
      store_id, user_id, label, city, address_line, building, entrance, floor, apartment, landmark, is_default
    ) VALUES (
      v_store, p_user, NULLIF(btrim(p_data->>'label'), ''), NULLIF(btrim(p_data->>'city'), ''),
      btrim(p_data->>'address_line'), NULLIF(btrim(p_data->>'building'), ''), NULLIF(btrim(p_data->>'entrance'), ''),
      NULLIF(btrim(p_data->>'floor'), ''), NULLIF(btrim(p_data->>'apartment'), ''), NULLIF(btrim(p_data->>'landmark'), ''),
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

REVOKE ALL ON FUNCTION public.save_customer_address(uuid, jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_customer_address(uuid, jsonb, uuid) TO service_role, store_api;

CREATE FUNCTION public.delete_customer_address(p_user uuid, p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
  v_was_default boolean;
BEGIN
  PERFORM public.assert_row_in_store('users', p_user);
  SELECT u.store_id INTO v_store FROM public.users AS u WHERE u.id = p_user;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('customer_addresses:' || p_user::text, 0));
  DELETE FROM public.customer_addresses AS a
  WHERE a.id = p_id AND a.store_id = v_store AND a.user_id = p_user
  RETURNING a.is_default INTO v_was_default;
  IF v_was_default IS NULL THEN
    RAISE EXCEPTION 'Address not found' USING ERRCODE = 'CA002';
  END IF;
  IF v_was_default THEN
    UPDATE public.customer_addresses AS a SET is_default = true, updated_at = now()
    WHERE a.id = (SELECT b.id FROM public.customer_addresses AS b
                  WHERE b.store_id = v_store AND b.user_id = p_user AND NOT b.is_gift
                  ORDER BY b.last_used_at DESC, b.created_at DESC, b.id LIMIT 1);
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.delete_customer_address(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_customer_address(uuid, uuid) TO service_role, store_api;
