-- Undo 20261224170000_order_recipients.sql. Run after 20261224170100's rollback. Gift rows are lost; their orders stay.
DROP TRIGGER IF EXISTS trg_orders_recipient_prepaid_guard ON public.orders;
DROP FUNCTION IF EXISTS public.guard_recipient_order_prepaid();
DROP FUNCTION IF EXISTS public.recipient_pays_enabled(uuid);
DROP FUNCTION IF EXISTS public.recipient_orders_enabled(uuid);
DROP TABLE IF EXISTS public.order_recipients;
DROP FUNCTION IF EXISTS public.trg_order_recipients_guard();
