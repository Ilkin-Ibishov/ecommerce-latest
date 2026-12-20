-- #540 F4 (docs/design-notes/rbac-v1.md §9.4 step 1, Appendix C rows 19-20, 31, 33-34, 36-47; S34): browsers may no
-- longer write the 13 catalog and stock tables through Supabase REST. Only the API writes them (service_role with
-- x-store-id, or store_api), behind its permission checks. Before this, anon and authenticated held INSERT, UPDATE
-- and DELETE on all 13, an "admin write" policy let any users.role = 'admin' session write directly, and a staff
-- session could insert suppliers, insert and update barcodes, and write option types, option values and variant
-- option links, with none of the API's checks or audit rows.
--
-- The admin panel and the storefront only read these tables directly (artifacts/store/src: no insert, update, upsert
-- or delete on a Supabase client; invariant no-client-table-writes), so every read stays: each table keeps its
-- "public read" policy, and suppliers, variant_barcodes and categories keep a team read policy (replaced in
-- 20261221120200). Dropping a FOR ALL "admin write" policy also drops its SELECT arm; the owner still reads every row
-- through those read policies (the owner holds every permission). store_api_scope and store_isolation are unchanged.
-- Not touched (§9.4): cart_items, wishlists, users column grants, store_settings.
--
-- No data changes: the same on an empty database and on one with rows.
-- Rollback: supabase/rollbacks/20261221120000_rbac_close_catalog_writes.down.sql

-- 1. Grants. products never granted INSERT and product_specs never granted anon a write; REVOKE of a privilege that
--    is not held is a no-op, so one statement covers all 13.
REVOKE INSERT, UPDATE, DELETE ON
  public.suppliers,
  public.variant_barcodes,
  public.product_option_types,
  public.product_option_values,
  public.variant_option_values,
  public.categories,
  public.category_translations,
  public.product_categories,
  public.product_images,
  public.product_specs,
  public.product_translations,
  public.product_variants,
  public.products
FROM anon, authenticated;

-- 2. Write policies (Appendix C "drop-write"). Without the grants above they can no longer apply.
DROP POLICY "Suppliers: admin write" ON public.suppliers;
DROP POLICY "Suppliers: staff insert" ON public.suppliers;
DROP POLICY "variant_barcodes: admin write" ON public.variant_barcodes;
DROP POLICY "variant_barcodes: staff insert" ON public.variant_barcodes;
DROP POLICY "variant_barcodes: staff update" ON public.variant_barcodes;
DROP POLICY "OptionTypes: admin/staff write" ON public.product_option_types;
DROP POLICY "OptionValues: admin/staff write" ON public.product_option_values;
DROP POLICY "VarOptValues: admin/staff write" ON public.variant_option_values;
DROP POLICY "Categories: admin write" ON public.categories;
DROP POLICY "CatTrans: admin write" ON public.category_translations;
DROP POLICY "ProdCats: admin write" ON public.product_categories;
DROP POLICY "ProdImages: admin write" ON public.product_images;
DROP POLICY "ProductSpecs: admin write" ON public.product_specs;
DROP POLICY "ProdTrans: admin write" ON public.product_translations;
DROP POLICY "Variants: admin write" ON public.product_variants;
DROP POLICY "Products: admin write" ON public.products;
