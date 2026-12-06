-- Atomic catalog write RPCs for categories, bundles, and brand reordering (API-007).
-- Each function is SECURITY DEFINER with service_role-only execution so multi-table
-- writes execute inside a single Postgres transaction and roll back cleanly on failure.

CREATE OR REPLACE FUNCTION public.admin_save_category(
  p_category_id uuid,
  p_slug text,
  p_icon_url text,
  p_parent_id uuid,
  p_translations jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_store_id uuid;
BEGIN
  IF p_category_id IS NOT NULL AND p_parent_id = p_category_id THEN
    RAISE EXCEPTION 'Category cannot be its own parent' USING ERRCODE = 'ST018';
  END IF;

  IF p_category_id IS NULL THEN
    INSERT INTO public.categories (slug, icon_url, parent_id)
    VALUES (p_slug, p_icon_url, p_parent_id)
    RETURNING id, store_id INTO v_id, v_store_id;
  ELSE
    UPDATE public.categories
    SET slug = p_slug,
        icon_url = p_icon_url,
        parent_id = p_parent_id
    WHERE id = p_category_id
    RETURNING id, store_id INTO v_id, v_store_id;

    IF v_id IS NULL THEN
      RAISE EXCEPTION 'Category not found' USING ERRCODE = 'ST016';
    END IF;

    DELETE FROM public.category_translations WHERE category_id = v_id;
  END IF;

  INSERT INTO public.category_translations (category_id, store_id, lang_code, title)
  SELECT v_id, v_store_id, tr->>'lang_code', tr->>'title'
  FROM jsonb_array_elements(COALESCE(p_translations, '[]'::jsonb)) AS tr;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_save_category(uuid, text, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_category(uuid, text, text, uuid, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_save_bundle(
  p_bundle_id uuid,
  p_name text,
  p_bundle_price numeric,
  p_is_active boolean,
  p_actor_id uuid,
  p_lines jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_store_id uuid;
BEGIN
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
$$;

REVOKE ALL ON FUNCTION public.admin_save_bundle(uuid, text, numeric, boolean, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_bundle(uuid, text, numeric, boolean, uuid, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_reorder_brands(
  p_ids uuid[]
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_expected_count integer;
  v_matched_count integer;
BEGIN
  IF p_ids IS NULL OR array_length(p_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'Brand ID list must not be empty' USING ERRCODE = 'ST018';
  END IF;

  IF (SELECT count(DISTINCT u) FROM unnest(p_ids) AS u) <> array_length(p_ids, 1) THEN
    RAISE EXCEPTION 'Duplicate brand IDs are not allowed' USING ERRCODE = 'ST018';
  END IF;

  PERFORM 1 FROM public.brand_entries ORDER BY id FOR UPDATE;

  SELECT count(*) INTO v_expected_count FROM public.brand_entries;
  SELECT count(*) INTO v_matched_count
  FROM public.brand_entries be
  WHERE be.id = ANY(p_ids);

  IF v_matched_count <> array_length(p_ids, 1) OR v_expected_count <> array_length(p_ids, 1) THEN
    RAISE EXCEPTION 'Brand IDs must match all existing brands' USING ERRCODE = 'ST018';
  END IF;

  UPDATE public.brand_entries AS be
  SET sort_order = ord.pos - 1,
      updated_at = now()
  FROM unnest(p_ids) WITH ORDINALITY AS ord(id, pos)
  WHERE be.id = ord.id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_reorder_brands(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reorder_brands(uuid[]) TO service_role;
