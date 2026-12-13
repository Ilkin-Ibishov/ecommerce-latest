-- S12: visible product counts per category in one query (design note categories-and-delivery-methods.md §2 rule 4).
-- A product counts once per category even when it is linked to a main category and its subcategory. A main
-- category's count includes its active subcategories'; a hidden subcategory adds nothing. Only products with a
-- price above 0 count. Scoped to the request's store explicitly, because the service-role client skips RLS.
-- Categories with no visible product are absent from the result (count 0).
CREATE FUNCTION public.category_product_counts()
 RETURNS TABLE(category_id uuid, product_count bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select c.id, count(distinct pc.product_id)
  from public.categories c
  join public.categories m
    on m.store_id = c.store_id and (m.id = c.id or (m.parent_id = c.id and m.is_active))
  join public.product_categories pc on pc.store_id = m.store_id and pc.category_id = m.id
  join public.products p on p.store_id = pc.store_id and p.id = pc.product_id and p.price > 0
  where c.store_id = public.current_store_id()
  group by c.id
$function$;

REVOKE ALL ON FUNCTION public.category_product_counts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.category_product_counts() TO service_role, store_api;
