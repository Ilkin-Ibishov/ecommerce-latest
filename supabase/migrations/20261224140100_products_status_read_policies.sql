-- #658: the shop window reads products straight from the browser with the anon key, so the read policy is the real
-- gate. Visitors and customers see only active products; the shop's team still sees every product of its store,
-- with the same permissions that read stock and orders (as "Categories: team read" and the availability view).
-- A hidden or archived product's titles, descriptions and pictures are not readable by visitors either: their read
-- policies ask the products policy (the EXISTS runs under the caller's own RLS). Variants, specs and options stay
-- readable: they name no product on their own and the cart reads them through the API.
-- The API (store_api) keeps its own store_api_scope policy and reads every product of its store.
-- No data changes: the same on an empty database and on one with rows. Every product is active after the previous
-- migration, so every read gives the same rows as before until a product is hidden or archived.
-- Rollback: supabase/rollbacks/20261224140100_products_status_read_policies.down.sql
DROP POLICY "Products: public read" ON public.products;
CREATE POLICY "Products: public read" ON public.products FOR SELECT TO public
  USING (status = 'active');
CREATE POLICY "Products: team read" ON public.products FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('products.view'))
         OR (SELECT public.has_my_permission('stock.view'))
         OR (SELECT public.has_my_permission('counter.view'))
         OR (SELECT public.has_my_permission('orders.view')));

DROP POLICY "ProdTrans: public read" ON public.product_translations;
CREATE POLICY "ProdTrans: public read" ON public.product_translations FOR SELECT TO public
  USING (EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_translations.product_id));

DROP POLICY "ProdImages: public read" ON public.product_images;
CREATE POLICY "ProdImages: public read" ON public.product_images FOR SELECT TO public
  USING (EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_images.product_id));
