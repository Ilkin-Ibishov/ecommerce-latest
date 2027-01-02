-- Rollback of 20270102130400_counter_sales_seller_not_null.sql. Not applied by any tool.
ALTER TABLE public.counter_sales ALTER COLUMN seller_id DROP NOT NULL;
