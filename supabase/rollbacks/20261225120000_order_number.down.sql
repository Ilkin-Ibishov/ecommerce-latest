-- Rollback of 20261225120000_order_number.sql: drops the order number, its trigger and the stores' order counters.
DROP TRIGGER trg_orders_number ON public.orders;
DROP FUNCTION public.trg_orders_number();
ALTER TABLE public.orders DROP CONSTRAINT chk_orders_order_number;
ALTER TABLE public.orders DROP CONSTRAINT orders_store_order_number_key;
ALTER TABLE public.orders DROP COLUMN order_number;
DELETE FROM public.store_counters WHERE counter_key = 'order';
