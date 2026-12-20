-- Rollback of 20261221120300_drop_variant_price_guard.sql (#540). Not applied by any tool.
-- Re-creates the function as defined in 20261130061537_remote_schema.sql with the search_path pinned by
-- 20261206160000_pin_function_search_path.sql, its grants as they stood (EXECUTE to PUBLIC, anon, authenticated,
-- postgres, service_role), and the trigger.
CREATE OR REPLACE FUNCTION public.trg_guard_staff_price_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
BEGIN
  IF NEW.price IS DISTINCT FROM OLD.price THEN
    IF EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'staff') THEN
      RAISE EXCEPTION 'Staff are not permitted to change product prices' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.trg_guard_staff_price_update() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.trg_guard_staff_price_update() TO anon;
GRANT EXECUTE ON FUNCTION public.trg_guard_staff_price_update() TO authenticated;
GRANT EXECUTE ON FUNCTION public.trg_guard_staff_price_update() TO service_role;

CREATE TRIGGER product_variants_guard_price
  BEFORE UPDATE OF price ON public.product_variants
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_staff_price_update();
