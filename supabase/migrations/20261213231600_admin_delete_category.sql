-- S12: delete a category in one transaction (design note categories-and-delivery-methods.md §2 rule 11).
-- An empty category is deleted. One that holds products needs a target category (ST203): its products move there
-- (a product already in the target keeps one link), its size guides move there and coupons that name it name the
-- target. Its subcategories become main categories with their own products, placed last; nothing cascades to them. A
-- subcategory of a hidden category stays hidden after the move, so a delete never shows anything new.
-- Without products, coupons drop the deleted id and its size guides go with it (as before). Returns the counts for
-- the audit row. ST201: target is the category itself. ST202: target not found in this store.
CREATE FUNCTION public.admin_delete_category(p_category_id uuid, p_target_category_id uuid DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid;
  v_active boolean;
  v_products integer;
  v_subs integer;
  v_root_next integer;
BEGIN
  PERFORM public.assert_row_in_store('categories', p_category_id);
  PERFORM public.assert_row_in_store('categories', p_target_category_id);

  SELECT c.store_id, c.is_active INTO v_store, v_active
  FROM public.categories c
  WHERE c.id = p_category_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Category not found' USING ERRCODE = 'ST016';
  END IF;

  IF p_target_category_id IS NOT NULL THEN
    IF p_target_category_id = p_category_id THEN
      RAISE EXCEPTION 'A category cannot move its products to itself' USING ERRCODE = 'ST201';
    END IF;
    PERFORM 1 FROM public.categories t
    WHERE t.id = p_target_category_id AND t.store_id = v_store
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Target category not found' USING ERRCODE = 'ST202';
    END IF;
  END IF;

  SELECT count(*)::integer INTO v_products
  FROM public.product_categories pc
  WHERE pc.category_id = p_category_id AND pc.store_id = v_store;

  IF v_products > 0 AND p_target_category_id IS NULL THEN
    RAISE EXCEPTION 'Pick a category to move its products to' USING ERRCODE = 'ST203';
  END IF;

  IF p_target_category_id IS NOT NULL THEN
    INSERT INTO public.product_categories (product_id, store_id, category_id)
    SELECT pc.product_id, pc.store_id, p_target_category_id
    FROM public.product_categories pc
    WHERE pc.category_id = p_category_id AND pc.store_id = v_store
    ON CONFLICT (product_id, category_id) DO NOTHING;

    UPDATE public.size_guides g
    SET category_id = p_target_category_id
    WHERE g.category_id = p_category_id AND g.store_id = v_store;
  END IF;

  UPDATE public.coupons cp
  SET scope_ids = CASE
    WHEN p_target_category_id IS NULL THEN array_remove(cp.scope_ids, p_category_id)
    ELSE ARRAY(SELECT DISTINCT x FROM unnest(array_replace(cp.scope_ids, p_category_id, p_target_category_id)) AS x)
  END
  WHERE cp.store_id = v_store AND p_category_id = ANY (cp.scope_ids);

  SELECT COALESCE(max(r.position) + 1, 0) INTO v_root_next
  FROM public.categories r
  WHERE r.store_id = v_store AND r.parent_id IS NULL;

  WITH subs AS (
    SELECT s.id, row_number() OVER (ORDER BY s.position, s.slug, s.id) AS rn
    FROM public.categories s
    WHERE s.store_id = v_store AND s.parent_id = p_category_id
  )
  UPDATE public.categories c
  SET parent_id = NULL, position = v_root_next + subs.rn::integer - 1, is_active = c.is_active AND v_active
  FROM subs
  WHERE c.id = subs.id;
  GET DIAGNOSTICS v_subs = ROW_COUNT;

  DELETE FROM public.categories c WHERE c.id = p_category_id AND c.store_id = v_store;

  RETURN jsonb_build_object('moved_products', v_products, 'promoted_subcategories', v_subs);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_delete_category(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_category(uuid, uuid) TO service_role, store_api;
