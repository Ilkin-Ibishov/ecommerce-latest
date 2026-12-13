-- Issue #309: a store keeps at least one owner.
-- ensure_an_admin_remains() used to check that some admin existed in the whole table, so a store could lose its
-- only owner while another store still had one. It now checks the store of the row that lost the role, and takes
-- the same per-store lock as set_user_role (20261213190100), so role changes in different stores no longer wait
-- on each other. Store purge disables user triggers, so deleting a whole store is not affected.
CREATE OR REPLACE FUNCTION public.ensure_an_admin_remains()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Admin role changes require READ COMMITTED isolation' USING ERRCODE = 'ST042';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('users.owner:' || coalesce(OLD.store_id::text, '')));
  IF NOT EXISTS (
    SELECT 1 FROM public.users AS u
    WHERE u.role = 'admin' AND u.store_id IS NOT DISTINCT FROM OLD.store_id
  ) THEN
    RAISE EXCEPTION 'At least one admin must remain in the store' USING ERRCODE = 'ST040';
  END IF;
  RETURN NULL;
END;
$function$;
