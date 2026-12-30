-- Availability of the listed products only. product_variant_public_availability computes every variant of the
-- store before PostgREST can filter it. Same store scoping, columns and grants as
-- private.public_variant_availability() (latest: 20261227221000_variant_lifecycle.sql): a SECURITY DEFINER
-- function in schema private, with a SECURITY INVOKER entry point in public. The view stays for other callers.

CREATE OR REPLACE FUNCTION private.public_variant_availability_for(p_product_ids uuid[])
 RETURNS TABLE(variant_id uuid, product_id uuid, available_quantity numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT a.variant_id, a.product_id, a.available_quantity
  FROM public.product_variant_availability AS a
  JOIN public.product_variants AS pv ON pv.id = a.variant_id
  WHERE a.product_id = ANY (p_product_ids)
    AND pv.archived_at IS NULL
    AND (pv.store_id = public.current_store_id()
         OR (public.current_store_id() IS NULL
             AND (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') = 'service_role'))
$function$;

REVOKE ALL ON FUNCTION private.public_variant_availability_for(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.public_variant_availability_for(uuid[]) TO anon, authenticated, service_role, store_api;

CREATE OR REPLACE FUNCTION public.product_variant_availability_for(p_product_ids uuid[])
 RETURNS TABLE(variant_id uuid, product_id uuid, available_quantity numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT f.variant_id, f.product_id, f.available_quantity
  FROM private.public_variant_availability_for(p_product_ids) AS f
$function$;

REVOKE ALL ON FUNCTION public.product_variant_availability_for(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.product_variant_availability_for(uuid[]) TO anon, authenticated, service_role, store_api;
