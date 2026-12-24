-- Rollback of 20261224140400_products_status_sale_guards.sql.
DROP TRIGGER trg_counter_sale_lines_zz_product_on_sale ON public.counter_sale_lines;
DROP FUNCTION public.trg_counter_sale_line_product_on_sale();
DROP TRIGGER trg_order_items_zz_product_on_sale ON public.order_items;
DROP FUNCTION public.trg_order_item_product_on_sale();
