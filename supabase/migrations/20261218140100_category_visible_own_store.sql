-- #366 D8e: private.category_is_visible is SECURITY DEFINER and answered for a category of any store. It now answers
-- only for the caller's own store (current_store_id()); another store's category, or no known store, gives false.
-- Source: 20261213231300_category_visibility.sql; only the store_id predicate is new. Signature, language, STABLE,
-- SECURITY DEFINER, search_path and grants are unchanged, and so is the "Categories: public read" policy.
-- No data changes: same on an empty database and on one with rows. The storefront always sends x-store-id, so its
-- reads are unchanged.
CREATE OR REPLACE FUNCTION private.category_is_visible(p_category_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((
    select c.is_active and (p.id is null or p.is_active)
    from public.categories c
    left join public.categories p on p.id = c.parent_id and p.store_id = c.store_id
    where c.id = p_category_id
      and c.store_id = (select public.current_store_id())
  ), false)
$function$;
