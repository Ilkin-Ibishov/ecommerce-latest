-- #654: Kim nə etdi reads one store's lines newest first, and filters them by person. RLS adds store_id to every
-- read, so both indexes lead with it; the page stays fast with years of lines (12 months kept, 3 years on Pro).
-- Applies to an empty database and to one with rows (plain CREATE INDEX; the log is small, so no CONCURRENTLY).
-- Rollback: supabase/rollbacks/20261224100300_audit_log_store_indexes.down.sql
CREATE INDEX audit_log_store_created_idx ON public.audit_log (store_id, created_at DESC, id DESC);
CREATE INDEX audit_log_store_actor_created_idx ON public.audit_log (store_id, actor_id, created_at DESC);
