-- #656: fill actor_name on the lines written before 20261224100100, from the actor's current name. A line whose
-- actor was already removed (actor_id NULL) cannot be named and keeps showing "Naməlum".
-- A store with no lines changes nothing. Runs once; the trigger fills every later line.
-- Rollback: none needed (the column's rollback drops it).
UPDATE public.audit_log a
SET actor_name = NULLIF(btrim(u.full_name), '')
FROM public.users u
WHERE a.actor_id IS NOT NULL AND a.actor_name IS NULL AND u.id = a.actor_id AND u.store_id = a.store_id;
