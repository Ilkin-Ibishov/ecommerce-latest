-- T2 PR 5a: availability views follow the caller's store (docs/design-notes/multi-tenancy-t2.md §9).
-- private.public_variant_availability() is SECURITY DEFINER, so it skipped RLS and returned every store's
-- variants to anon. It now returns only the caller's store (the header, the user's store or the store_api claim).
-- service_role (no store of its own) still sees all stores until the API moves to store_api.
-- product_variant_availability becomes security_invoker so store_api reads it through RLS.

CREATE OR REPLACE FUNCTION private.public_variant_availability()
 RETURNS TABLE(variant_id uuid, product_id uuid, available_quantity numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select a.variant_id, a.product_id, a.available_quantity
  from public.product_variant_availability a
  join public.product_variants pv on pv.id = a.variant_id
  where pv.store_id = public.current_store_id()
     or (public.current_store_id() is null
         and (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') = 'service_role')
$function$;

ALTER VIEW public.product_variant_availability SET (security_invoker = true);

GRANT USAGE ON SCHEMA private TO store_api;
GRANT EXECUTE ON FUNCTION private.public_variant_availability() TO store_api;
GRANT SELECT ON public.product_variant_availability TO store_api;
GRANT SELECT ON public.product_variant_public_availability TO store_api;
GRANT SELECT ON public.reservations_view TO store_api;
