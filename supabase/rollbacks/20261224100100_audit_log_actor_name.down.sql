-- Rollback of 20261224100100_audit_log_actor_name.sql (and its backfill 20261224100200).
DROP TRIGGER audit_log_fill_actor_name ON public.audit_log;
DROP FUNCTION public.audit_log_fill_actor_name();
ALTER TABLE public.audit_log DROP COLUMN actor_name;
