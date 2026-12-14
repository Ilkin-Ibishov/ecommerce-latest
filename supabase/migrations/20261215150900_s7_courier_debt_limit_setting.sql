-- S7 follow-up (#345; rules 06-money D "Courier cash"): the store's courier cash debt limit, default 200 AZN, kept
-- with the other till limits. counter_settings_effective is replaced (same signature, grants) so a store that never
-- saved its settings reads the new default too. A defaulted column: the same on an empty database and on one with rows.
ALTER TABLE public.counter_settings
  ADD COLUMN courier_debt_limit numeric(12,2) NOT NULL DEFAULT 200
    CONSTRAINT chk_counter_settings_courier_debt_limit CHECK (courier_debt_limit >= 0);

CREATE OR REPLACE FUNCTION public.counter_settings_effective(p_store_id uuid)
RETURNS public.counter_settings
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT s.* FROM (
    SELECT cs.* FROM public.counter_settings cs WHERE cs.store_id = p_store_id
    UNION ALL
    SELECT p_store_id, 10, true, NULL, 100, 30, true, 1000, NULL, NULL, now(), 200
    WHERE NOT EXISTS (SELECT 1 FROM public.counter_settings cs2 WHERE cs2.store_id = p_store_id)
  ) s
  -- Only the caller's own store (the request's store): another store's id reads nothing.
  WHERE p_store_id = public.default_store_id()
$function$;
REVOKE ALL ON FUNCTION public.counter_settings_effective(uuid) FROM PUBLIC, anon, authenticated, store_api;
GRANT EXECUTE ON FUNCTION public.counter_settings_effective(uuid) TO service_role;
