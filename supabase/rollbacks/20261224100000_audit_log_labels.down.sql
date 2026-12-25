-- Rollback of 20261224100000_audit_log_labels.sql. Lines written meanwhile keep their label and names in changes.
DROP TRIGGER audit_log_fill_labels ON public.audit_log;
DROP FUNCTION public.audit_log_fill_labels();
DROP FUNCTION public.audit_entity_label(text, uuid);
DROP FUNCTION public.audit_entity_label_in(uuid, text, uuid);
