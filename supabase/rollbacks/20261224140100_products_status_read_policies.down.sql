-- Rollback of 20261224140100_products_status_read_policies.sql: the policies as 20261130061537_remote_schema.sql made them.
DROP POLICY "Products: team read" ON public.products;
DROP POLICY "Products: public read" ON public.products;
CREATE POLICY "Products: public read" ON public.products FOR SELECT TO public USING (true);
DROP POLICY "ProdTrans: public read" ON public.product_translations;
CREATE POLICY "ProdTrans: public read" ON public.product_translations FOR SELECT TO public USING (true);
DROP POLICY "ProdImages: public read" ON public.product_images;
CREATE POLICY "ProdImages: public read" ON public.product_images FOR SELECT TO public USING (true);
