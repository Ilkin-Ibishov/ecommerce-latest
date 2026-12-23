-- #617: the store's switch for delivery hours ("slots") and how far ahead a window must start. Functions only, no data
-- changes: both settings are unset in every store, so slots stay off and the lead time is 120 minutes.
--   delivery_slots_enabled: store setting 'true' turns the hours on; anything else, or unset, is off.
--   delivery_slot_lead_minutes: store setting 0 to 720; 120 when unset or of another form.
-- Read by delivery_day_options and apply_order_schedule (next migrations), which run with the owner's rights.
-- Rollback: supabase/rollbacks/20261223140000_delivery_slot_settings.down.sql
CREATE FUNCTION public.delivery_slots_enabled(p_store uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  SELECT EXISTS (SELECT 1 FROM public.store_settings AS s
                 WHERE s.store_id = p_store AND s.key = 'delivery_slots_enabled' AND s.value = 'true');
$function$;

CREATE FUNCTION public.delivery_slot_lead_minutes(p_store uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  SELECT COALESCE((SELECT s.value::integer FROM public.store_settings AS s
                   WHERE s.store_id = p_store AND s.key = 'delivery_slot_lead_minutes'
                     AND s.value ~ '^[0-9]{1,3}$' AND s.value::integer <= 720), 120);
$function$;

REVOKE ALL ON FUNCTION public.delivery_slots_enabled(uuid) FROM PUBLIC, anon, authenticated, store_api;
REVOKE ALL ON FUNCTION public.delivery_slot_lead_minutes(uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.delivery_slots_enabled(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.delivery_slot_lead_minutes(uuid) TO service_role;
