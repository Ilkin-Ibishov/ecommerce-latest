-- S6 zero-price till sale guard (docs/design-notes/counter-zero-sale-guard.md): per-store toggle allowing only
-- the owner to ring up a 0.00 AZN line or sale (with a mandatory reason). Defaults to false so accidental 0.00 sales
-- are blocked. counter_settings_effective is replaced (same signature, grants). A defaulted column: the same on an
-- empty database and on one with rows.
ALTER TABLE public.counter_settings
  ADD COLUMN allow_zero_price_sale boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.counter_settings_effective(p_store_id uuid)
RETURNS public.counter_settings
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT s.* FROM (
    SELECT cs.* FROM public.counter_settings cs WHERE cs.store_id = p_store_id
    UNION ALL
    SELECT p_store_id, 10, true, NULL, 100, 30, true, 1000, NULL, NULL, now(), 200, false
    WHERE NOT EXISTS (SELECT 1 FROM public.counter_settings cs2 WHERE cs2.store_id = p_store_id)
  ) s
  -- Only the caller's own store (the request's store): another store's id reads nothing.
  WHERE p_store_id = public.default_store_id()
$function$;
REVOKE ALL ON FUNCTION public.counter_settings_effective(uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.counter_settings_effective(uuid) TO service_role;
