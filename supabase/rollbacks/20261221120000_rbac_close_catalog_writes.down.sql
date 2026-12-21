-- Rollback of 20261221120000_rbac_close_catalog_writes.sql (#540). Not applied by any tool.
-- Restores the grants exactly as they were (pg_class.relacl before F4) and re-creates the 16 write policies from
-- the catalog as they stood after 20261221100700 (originally 20261130061537_remote_schema.sql,
-- 20261204090000_product_specs.sql and 20261216130000_products_no_client_insert.sql).

-- 1. Grants. products had UPDATE and DELETE only (no INSERT since 20261216130000); product_specs gave anon SELECT only.
GRANT INSERT, UPDATE, DELETE ON
  public.suppliers,
  public.variant_barcodes,
  public.product_option_types,
  public.product_option_values,
  public.variant_option_values,
  public.categories,
  public.category_translations,
  public.product_categories,
  public.product_images,
  public.product_translations,
  public.product_variants
TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.product_specs TO authenticated;
GRANT UPDATE, DELETE ON public.products TO anon, authenticated;

-- 2. Policies.
CREATE POLICY "Categories: admin write" ON public.categories AS PERMISSIVE FOR ALL TO public
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));
CREATE POLICY "CatTrans: admin write" ON public.category_translations AS PERMISSIVE FOR ALL TO public
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));
CREATE POLICY "ProdCats: admin write" ON public.product_categories AS PERMISSIVE FOR ALL TO public
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));
CREATE POLICY "ProdImages: admin write" ON public.product_images AS PERMISSIVE FOR ALL TO public
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));
CREATE POLICY "OptionTypes: admin/staff write" ON public.product_option_types AS PERMISSIVE FOR ALL TO public
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));
CREATE POLICY "OptionValues: admin/staff write" ON public.product_option_values AS PERMISSIVE FOR ALL TO public
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));
CREATE POLICY "ProductSpecs: admin write" ON public.product_specs AS PERMISSIVE FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
CREATE POLICY "ProdTrans: admin write" ON public.product_translations AS PERMISSIVE FOR ALL TO public
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));
CREATE POLICY "Variants: admin write" ON public.product_variants AS PERMISSIVE FOR ALL TO public
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));
CREATE POLICY "Products: admin write" ON public.products AS PERMISSIVE FOR ALL TO public
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));
CREATE POLICY "Suppliers: admin write" ON public.suppliers AS PERMISSIVE FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
CREATE POLICY "Suppliers: staff insert" ON public.suppliers AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))));
CREATE POLICY "variant_barcodes: admin write" ON public.variant_barcodes AS PERMISSIVE FOR ALL TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'admin'::text)))));
CREATE POLICY "variant_barcodes: staff insert" ON public.variant_barcodes AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))));
CREATE POLICY "variant_barcodes: staff update" ON public.variant_barcodes AS PERMISSIVE FOR UPDATE TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = 'staff'::text)))));
CREATE POLICY "VarOptValues: admin/staff write" ON public.variant_option_values AS PERMISSIVE FOR ALL TO public
  USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = auth.uid()) AND (u.role = ANY (ARRAY['admin'::text, 'staff'::text]))))));
