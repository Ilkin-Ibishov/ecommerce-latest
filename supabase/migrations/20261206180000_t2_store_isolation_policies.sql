-- T2 PR 2: store isolation on every tenant table (docs/design-notes/multi-tenancy-t2.md §3, §7).
-- Existing permissive policies stay: they say WHO may act. The RESTRICTIVE policy added here says
-- WHICH STORE: it is ANDed with them, so a signed-in admin of store A can no longer touch store B,
-- an anonymous visitor sees only the store named by the x-store-id header, and store_api only the
-- store in its signed claim (PUBLIC-role policies such as "public read" apply to it too).
-- store_api also gets one permissive per-store policy and plain DML grants.
-- store_counters, store_domains and store_signups are platform tables: service_role only, no policy.
-- Append-only ledgers (counter_sale_payments, stock_movements): clients never write them, so the
-- restrictive policy covers reads only and store_api may only read; writes go through definer RPCs.

CREATE POLICY store_isolation ON public.admin_inbox_seen AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.admin_inbox_seen FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_inbox_seen TO store_api;

CREATE POLICY store_isolation ON public.audit_log AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.audit_log FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.audit_log TO store_api;

CREATE POLICY store_isolation ON public.banners AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.banners FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.banners TO store_api;

CREATE POLICY store_isolation ON public.brand_entries AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.brand_entries FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.brand_entries TO store_api;

CREATE POLICY store_isolation ON public.bundle_lines AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.bundle_lines FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bundle_lines TO store_api;

CREATE POLICY store_isolation ON public.bundles AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.bundles FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bundles TO store_api;

CREATE POLICY store_isolation ON public.cart_items AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.cart_items FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cart_items TO store_api;

CREATE POLICY store_isolation ON public.categories AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.categories FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.categories TO store_api;

CREATE POLICY store_isolation ON public.category_translations AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.category_translations FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.category_translations TO store_api;

CREATE POLICY store_isolation ON public.comments AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.comments FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.comments TO store_api;

CREATE POLICY store_isolation ON public.counter_sale_lines AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.counter_sale_lines FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.counter_sale_lines TO store_api;

CREATE POLICY store_isolation ON public.counter_sale_payments AS RESTRICTIVE FOR SELECT TO anon, authenticated, store_api
  USING (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.counter_sale_payments FOR SELECT TO store_api
  USING (store_id = public.current_store_id());
GRANT SELECT ON public.counter_sale_payments TO store_api;

CREATE POLICY store_isolation ON public.counter_sales AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.counter_sales FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.counter_sales TO store_api;

CREATE POLICY store_isolation ON public.coupon_usages AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.coupon_usages FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.coupon_usages TO store_api;

CREATE POLICY store_isolation ON public.coupons AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.coupons FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.coupons TO store_api;

CREATE POLICY store_isolation ON public.goods_receipt_costs AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.goods_receipt_costs FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.goods_receipt_costs TO store_api;

CREATE POLICY store_isolation ON public.goods_receipt_line_costs AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.goods_receipt_line_costs FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.goods_receipt_line_costs TO store_api;

CREATE POLICY store_isolation ON public.goods_receipt_lines AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.goods_receipt_lines FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.goods_receipt_lines TO store_api;

CREATE POLICY store_isolation ON public.goods_receipts AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.goods_receipts FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.goods_receipts TO store_api;

CREATE POLICY store_isolation ON public.notifications AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.notifications FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notifications TO store_api;

CREATE POLICY store_isolation ON public.order_admin_notes AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.order_admin_notes FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.order_admin_notes TO store_api;

CREATE POLICY store_isolation ON public.order_items AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.order_items FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.order_items TO store_api;

CREATE POLICY store_isolation ON public.order_status_history AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.order_status_history FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.order_status_history TO store_api;

CREATE POLICY store_isolation ON public.orders AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.orders FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.orders TO store_api;

CREATE POLICY store_isolation ON public.otp_requests AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.otp_requests FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.otp_requests TO store_api;

CREATE POLICY store_isolation ON public.page_translations AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.page_translations FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.page_translations TO store_api;

CREATE POLICY store_isolation ON public.pages AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.pages FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pages TO store_api;

CREATE POLICY store_isolation ON public.payment_methods AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.payment_methods FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payment_methods TO store_api;

CREATE POLICY store_isolation ON public.product_categories AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.product_categories FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_categories TO store_api;

CREATE POLICY store_isolation ON public.product_images AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.product_images FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_images TO store_api;

CREATE POLICY store_isolation ON public.product_option_types AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.product_option_types FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_option_types TO store_api;

CREATE POLICY store_isolation ON public.product_option_values AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.product_option_values FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_option_values TO store_api;

CREATE POLICY store_isolation ON public.product_specs AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.product_specs FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_specs TO store_api;

CREATE POLICY store_isolation ON public.product_translations AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.product_translations FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_translations TO store_api;

CREATE POLICY store_isolation ON public.product_variants AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.product_variants FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_variants TO store_api;

CREATE POLICY store_isolation ON public.products AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.products FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.products TO store_api;

CREATE POLICY store_isolation ON public.reservations AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.reservations FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reservations TO store_api;

CREATE POLICY store_isolation ON public.site_settings AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.site_settings FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.site_settings TO store_api;

CREATE POLICY store_isolation ON public.size_guides AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.size_guides FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.size_guides TO store_api;

CREATE POLICY store_isolation ON public.stock_movement_costs AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.stock_movement_costs FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stock_movement_costs TO store_api;

CREATE POLICY store_isolation ON public.stock_movements AS RESTRICTIVE FOR SELECT TO anon, authenticated, store_api
  USING (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.stock_movements FOR SELECT TO store_api
  USING (store_id = public.current_store_id());
GRANT SELECT ON public.stock_movements TO store_api;

CREATE POLICY store_isolation ON public.stocktake_line_snapshots AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.stocktake_line_snapshots FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stocktake_line_snapshots TO store_api;

CREATE POLICY store_isolation ON public.stocktake_lines AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.stocktake_lines FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stocktake_lines TO store_api;

CREATE POLICY store_isolation ON public.stocktake_opening_costs AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.stocktake_opening_costs FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stocktake_opening_costs TO store_api;

CREATE POLICY store_isolation ON public.stocktake_resolutions AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.stocktake_resolutions FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stocktake_resolutions TO store_api;

CREATE POLICY store_isolation ON public.stocktakes AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.stocktakes FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stocktakes TO store_api;

CREATE POLICY store_isolation ON public.store_settings AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.store_settings FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.store_settings TO store_api;

CREATE POLICY store_isolation ON public.suppliers AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.suppliers FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.suppliers TO store_api;

CREATE POLICY store_isolation ON public.users AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.users FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.users TO store_api;

CREATE POLICY store_isolation ON public.variant_barcodes AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.variant_barcodes FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.variant_barcodes TO store_api;

CREATE POLICY store_isolation ON public.variant_costs AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.variant_costs FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.variant_costs TO store_api;

CREATE POLICY store_isolation ON public.variant_option_values AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.variant_option_values FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.variant_option_values TO store_api;

CREATE POLICY store_isolation ON public.wishlists AS RESTRICTIVE FOR ALL TO anon, authenticated, store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
CREATE POLICY store_api_scope ON public.wishlists FOR ALL TO store_api
  USING (store_id = public.current_store_id()) WITH CHECK (store_id = public.current_store_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.wishlists TO store_api;
