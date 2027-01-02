-- Rollback of 20270102130000_earn_seller_columns.sql. Not applied by any tool.
DROP TRIGGER trg_counter_sales_seller_default ON public.counter_sales;
DROP FUNCTION public.trg_counter_sales_seller_default();
ALTER TABLE public.orders DROP CONSTRAINT orders_seller_id_fkey;
ALTER TABLE public.orders DROP COLUMN seller_id;
ALTER TABLE public.counter_sales DROP CONSTRAINT counter_sales_seller_id_fkey;
ALTER TABLE public.counter_sales DROP COLUMN seller_id;
