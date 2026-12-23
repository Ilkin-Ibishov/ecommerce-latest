-- Rollback of 20261223160000_drop_admin_save_bundle.sql: admin_save_bundle as in 20261207210100_t2_store_row_asserts_admin_rpcs.sql,
-- grants as in 20261207000400 and 20261207210200.
CREATE FUNCTION public.admin_save_bundle(p_bundle_id uuid, p_name text, p_bundle_price numeric, p_is_active boolean, p_actor_id uuid, p_lines jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_id uuid;
  v_store_id uuid;
BEGIN
  PERFORM public.assert_row_in_store('bundles', p_bundle_id);
  IF p_bundle_id IS NULL THEN
    INSERT INTO public.bundles (name, bundle_price, is_active, created_by)
    VALUES (p_name, p_bundle_price, COALESCE(p_is_active, true), p_actor_id)
    RETURNING id, store_id INTO v_id, v_store_id;
  ELSE
    UPDATE public.bundles
    SET name = p_name,
        bundle_price = p_bundle_price,
        is_active = COALESCE(p_is_active, true),
        updated_at = now()
    WHERE id = p_bundle_id
    RETURNING id, store_id INTO v_id, v_store_id;

    IF v_id IS NULL THEN
      RAISE EXCEPTION 'Bundle not found' USING ERRCODE = 'ST016';
    END IF;

    DELETE FROM public.bundle_lines WHERE bundle_id = v_id;
  END IF;

  INSERT INTO public.bundle_lines (bundle_id, store_id, variant_id, quantity)
  SELECT v_id, v_store_id, (line->>'variant_id')::uuid, (line->>'quantity')::integer
  FROM jsonb_array_elements(COALESCE(p_lines, '[]'::jsonb)) AS line;

  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_save_bundle(uuid, text, numeric, boolean, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_bundle(uuid, text, numeric, boolean, uuid, jsonb) TO service_role, store_api;
