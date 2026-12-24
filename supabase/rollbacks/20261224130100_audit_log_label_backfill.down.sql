-- Rollback of 20261224130100_audit_log_label_backfill.sql: removes only the names that migration added.
UPDATE public.audit_log
SET changes = changes - 'label' - 'label_backfilled'
WHERE jsonb_typeof(changes) = 'object' AND changes ? 'label_backfilled';
