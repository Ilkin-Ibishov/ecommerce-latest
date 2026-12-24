-- Rollback of 20261224100400_audit_missing_actions.sql. Lines written meanwhile stay in audit_log.
DROP TRIGGER audit_discounted_counter_sale ON public.counter_sales;
DROP TRIGGER audit_order_window_change ON public.order_window_changes;
DROP TRIGGER audit_order_address_change ON public.order_address_changes;
DROP FUNCTION public.audit_discounted_counter_sale();
DROP FUNCTION public.audit_order_window_change();
DROP FUNCTION public.audit_order_address_change();
DROP FUNCTION public.audit_jsonb_changes(jsonb, jsonb);
