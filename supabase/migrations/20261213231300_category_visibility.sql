-- S12: a hidden category, or a subcategory of a hidden main category, is off the storefront (design note
-- categories-and-delivery-methods.md §2 rule 5). Storefront pages read categories with the anon key, so the read
-- policy carries the rule; store staff still see every category of their store. The helper is SECURITY DEFINER in the private schema (as private.public_variant_availability)
-- because a policy on categories cannot query categories again (42P17); it only reads the row and its parent.
CREATE FUNCTION private.category_is_visible(p_category_id uuid)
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
  ), false)
$function$;

REVOKE ALL ON FUNCTION private.category_is_visible(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.category_is_visible(uuid) TO anon, authenticated, service_role, store_api;

DROP POLICY "Categories: public read" ON public.categories;

CREATE POLICY "Categories: public read" ON public.categories
  FOR SELECT
  TO PUBLIC
  USING (
    private.category_is_visible(id)
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid() AND u.role = ANY (ARRAY['admin'::text, 'staff'::text])
    )
  );
