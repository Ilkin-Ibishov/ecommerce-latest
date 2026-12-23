-- #656 (owner, Kim nə etdi audit 2026-12-24): each log line keeps the name of the person who acted, saved when the
-- line is written. audit_log.actor_id is ON DELETE SET NULL, so a removed staff member's lines showed "Naməlum";
-- with actor_name the page still shows who it was. A BEFORE INSERT trigger fills it from users.full_name in the
-- line's store when the writer gave none, so the routes and the database functions are covered alike.
-- Applies to an empty database and to one with rows: a nullable column, old rows are filled by the next migration.
-- Rollback: supabase/rollbacks/20261224100100_audit_log_actor_name.down.sql
ALTER TABLE public.audit_log ADD COLUMN actor_name text;

CREATE FUNCTION public.audit_log_fill_actor_name()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NEW.actor_id IS NOT NULL AND NEW.actor_name IS NULL THEN
    SELECT NULLIF(btrim(u.full_name), '') INTO NEW.actor_name
    FROM public.users u WHERE u.id = NEW.actor_id AND u.store_id = NEW.store_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER audit_log_fill_actor_name
  BEFORE INSERT ON public.audit_log
  FOR EACH ROW EXECUTE FUNCTION public.audit_log_fill_actor_name();

REVOKE ALL ON FUNCTION public.audit_log_fill_actor_name() FROM PUBLIC, anon, authenticated;
