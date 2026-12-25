-- Rollback of 20261225120200_audit_order_label_backfill.sql: puts back the id labels that migration replaced.
UPDATE public.audit_log
SET changes = (changes - 'label_before_number') || jsonb_build_object('label', changes ->> 'label_before_number')
WHERE jsonb_typeof(changes) = 'object' AND changes ? 'label_before_number';
