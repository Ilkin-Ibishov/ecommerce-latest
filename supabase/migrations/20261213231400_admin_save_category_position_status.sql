-- S12: admin_save_category also sets status and order, and keeps a changed link as an old link that redirects
-- (design note categories-and-delivery-methods.md §2 rules 5-7). Source: 20261207210100_t2_store_row_asserts_admin_rpcs.sql.
-- The two new arguments default to NULL, so existing callers (the admin page and product import) are unchanged:
-- NULL keeps the current status and place; a new category is active and goes last among its siblings, and a category
-- moved to another parent goes last there. A live link always wins: it is removed from every other category's old links.
-- No row changes here, so this applies to an empty database and to one with rows.
DROP FUNCTION public.admin_save_category(uuid, text, text, uuid, jsonb);

CREATE FUNCTION public.admin_save_category(
  p_category_id uuid,
  p_slug text,
  p_icon_url text,
  p_parent_id uuid,
  p_translations jsonb,
  p_is_active boolean DEFAULT NULL,
  p_position integer DEFAULT NULL
)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_id uuid;
  v_store_id uuid;
  v_old_slug text;
  v_old_parent uuid;
BEGIN
  PERFORM public.assert_row_in_store('categories', p_category_id);
  PERFORM public.assert_row_in_store('categories', p_parent_id);
  IF p_category_id IS NOT NULL AND p_parent_id = p_category_id THEN
    RAISE EXCEPTION 'Category cannot be its own parent' USING ERRCODE = 'ST018';
  END IF;
  IF p_position IS NOT NULL AND p_position < 0 THEN
    RAISE EXCEPTION 'Position must be 0 or more' USING ERRCODE = 'ST018';
  END IF;

  IF p_category_id IS NULL THEN
    INSERT INTO public.categories (slug, icon_url, parent_id, is_active)
    VALUES (p_slug, p_icon_url, p_parent_id, COALESCE(p_is_active, true))
    RETURNING id, store_id INTO v_id, v_store_id;

    UPDATE public.categories c
    SET position = COALESCE(p_position, (
      SELECT COALESCE(max(s.position) + 1, 0) FROM public.categories s
      WHERE s.store_id = v_store_id AND s.parent_id IS NOT DISTINCT FROM p_parent_id AND s.id <> v_id))
    WHERE c.id = v_id;
  ELSE
    SELECT c.slug, c.parent_id, c.store_id INTO v_old_slug, v_old_parent, v_store_id
    FROM public.categories c
    WHERE c.id = p_category_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Category not found' USING ERRCODE = 'ST016';
    END IF;

    UPDATE public.categories c
    SET slug = p_slug,
        icon_url = p_icon_url,
        parent_id = p_parent_id,
        is_active = COALESCE(p_is_active, c.is_active),
        position = CASE
          WHEN p_position IS NOT NULL THEN p_position
          WHEN p_parent_id IS DISTINCT FROM v_old_parent THEN (
            SELECT COALESCE(max(s.position) + 1, 0) FROM public.categories s
            WHERE s.store_id = v_store_id AND s.parent_id IS NOT DISTINCT FROM p_parent_id AND s.id <> c.id)
          ELSE c.position
        END,
        previous_slugs = CASE
          WHEN v_old_slug IS DISTINCT FROM p_slug
            THEN array_append(array_remove(array_remove(c.previous_slugs, v_old_slug), p_slug), v_old_slug)
          ELSE c.previous_slugs
        END
    WHERE c.id = p_category_id
    RETURNING c.id INTO v_id;

    DELETE FROM public.category_translations WHERE category_id = v_id;
  END IF;

  UPDATE public.categories o
  SET previous_slugs = array_remove(o.previous_slugs, p_slug)
  WHERE o.store_id = v_store_id AND o.id <> v_id AND p_slug = ANY (o.previous_slugs);

  INSERT INTO public.category_translations (category_id, store_id, lang_code, title)
  SELECT v_id, v_store_id, tr->>'lang_code', tr->>'title'
  FROM jsonb_array_elements(COALESCE(p_translations, '[]'::jsonb)) AS tr;

  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_save_category(uuid, text, text, uuid, jsonb, boolean, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_category(uuid, text, text, uuid, jsonb, boolean, integer) TO service_role, store_api;
