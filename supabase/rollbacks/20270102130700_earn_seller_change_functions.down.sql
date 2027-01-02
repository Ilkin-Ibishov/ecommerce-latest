-- Rollback of 20270102130700_earn_seller_change_functions.sql. Not applied by any tool.
DROP FUNCTION public.assign_order_seller(uuid, uuid, text, uuid);
DROP FUNCTION public.change_order_seller(uuid, uuid, text, uuid);
DROP FUNCTION public.change_counter_sale_seller(uuid, uuid, text, uuid);
DROP FUNCTION public.earn_require_change(uuid, text);
