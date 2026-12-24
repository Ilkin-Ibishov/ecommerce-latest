-- Rollback of 20261224140300_products_status_change_rules.sql.
DROP TRIGGER trg_products_zz_status ON public.products;
DROP FUNCTION public.trg_product_status_change();
