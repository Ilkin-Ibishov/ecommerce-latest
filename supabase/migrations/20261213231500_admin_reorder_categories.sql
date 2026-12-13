-- S12: manual order of the categories under one parent (design note categories-and-delivery-methods.md §2 rule 6).
-- p_parent_id NULL means the main categories. p_ids must list every category under that parent in this store exactly
-- once (ST200), so a stale screen cannot drop a category out of the order. Positions become 0, 1, 2 ... in that order.
CREATE FUNCTION public.admin_reorder_categories(p_parent_id uuid, p_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_store uuid := public.current_store_id();
  v_siblings uuid[];
BEGIN
  IF v_store IS NULL THEN
    RAISE EXCEPTION 'No store in this request' USING ERRCODE = '42501';
  END IF;
  PERFORM public.assert_row_in_store('categories', p_parent_id);
  PERFORM public.assert_rows_in_store('categories', p_ids);

  SELECT COALESCE(array_agg(c.id ORDER BY c.id), '{}'::uuid[]) INTO v_siblings
  FROM public.categories c
  WHERE c.store_id = v_store AND c.parent_id IS NOT DISTINCT FROM p_parent_id;

  IF p_ids IS NULL
     OR cardinality(p_ids) <> cardinality(v_siblings)
     OR (SELECT count(DISTINCT x) FROM unnest(p_ids) AS x) <> cardinality(v_siblings)
     OR EXISTS (SELECT 1 FROM unnest(p_ids) AS x WHERE x IS NULL OR NOT (x = ANY (v_siblings))) THEN
    RAISE EXCEPTION 'The order must list every category under this parent once' USING ERRCODE = 'ST200';
  END IF;

  UPDATE public.categories c
  SET position = (o.ord - 1)::integer
  FROM unnest(p_ids) WITH ORDINALITY AS o(id, ord)
  WHERE c.id = o.id AND c.store_id = v_store;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_reorder_categories(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reorder_categories(uuid, uuid[]) TO service_role, store_api;
