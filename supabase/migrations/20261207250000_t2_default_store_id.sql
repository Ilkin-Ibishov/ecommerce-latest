-- T2 PR 8a: store_id no longer defaults silently to the first store (design note §12).
-- default_store_id() = the request's store (current_store_id(): user's store, header, or store_api claim).
-- Any request that reaches the database through PostgREST has JWT claims, so with no store it yields NULL and the
-- NOT NULL constraint refuses the write. Only a direct database session with no request context at all
-- (migrations, the SQL Editor, pgTAP) falls back to the first store, so existing tooling keeps working.

CREATE FUNCTION public.default_store_id()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  select coalesce(
    public.current_store_id(),
    case when nullif(current_setting('request.jwt.claims', true), '') is null
      then '00000000-0000-4000-8000-000000000001'::uuid end
  )
$$;

REVOKE ALL ON FUNCTION public.default_store_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.default_store_id() TO anon, authenticated, service_role, store_api;

ALTER TABLE public.admin_inbox_seen ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.audit_log ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.banners ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.brand_entries ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.bundle_lines ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.bundles ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.cart_items ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.categories ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.category_translations ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.comments ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.counter_sale_lines ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.counter_sale_payments ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.counter_sales ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.coupon_usages ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.coupons ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.goods_receipt_costs ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.goods_receipt_line_costs ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.goods_receipt_lines ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.goods_receipts ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.notifications ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.order_admin_notes ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.order_items ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.order_status_history ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.orders ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.otp_requests ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.page_translations ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.pages ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.payment_methods ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.product_categories ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.product_images ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.product_option_types ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.product_option_values ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.product_specs ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.product_translations ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.product_variants ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.products ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.reservations ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.site_settings ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.size_guides ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.stock_movement_costs ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.stock_movements ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.stocktake_line_snapshots ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.stocktake_lines ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.stocktake_opening_costs ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.stocktake_resolutions ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.stocktakes ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.store_settings ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.suppliers ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.users ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.variant_barcodes ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.variant_costs ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.variant_option_values ALTER COLUMN store_id SET DEFAULT public.default_store_id();
ALTER TABLE public.wishlists ALTER COLUMN store_id SET DEFAULT public.default_store_id();
