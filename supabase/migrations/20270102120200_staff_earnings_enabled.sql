-- #958 (docs/design-notes/earn-01.md): the store switch staff_earnings_enabled.
-- On unless store_settings.value = 'false', the same read the design note names for delivery_self_delivery.
-- A missing row means on. No store row is inserted.
-- Applies to an empty database and to one with rows: a new function only.
-- Rollback: supabase/rollbacks/20270102120200_staff_earnings_enabled.down.sql
CREATE FUNCTION public.staff_earnings_enabled(p_store_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT COALESCE((SELECT ss.value <> 'false' FROM public.store_settings AS ss
                   WHERE ss.store_id = p_store_id AND ss.key = 'staff_earnings_enabled'), true)
$function$;

REVOKE ALL ON FUNCTION public.staff_earnings_enabled(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_earnings_enabled(uuid) TO service_role;
