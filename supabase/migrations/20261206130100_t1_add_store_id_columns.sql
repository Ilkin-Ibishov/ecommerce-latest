-- Shared Multi-Tenancy T1 (2/4): add store_id NOT NULL (metadata-only backfill)
-- and immutable store_id trigger to all 53 existing public tables.
-- DEFAULT is kept temporarily during T1-T2 so single-store tests pass, and dropped in T3.
-- Design note: docs/design-notes/shared-multi-tenancy-t1.md

DO $$
DECLARE
  v_tables text[] := ARRAY[
    'admin_inbox_seen',
    'audit_log',
    'banners',
    'brand_entries',
    'bundle_lines',
    'bundles',
    'cart_items',
    'categories',
    'category_translations',
    'comments',
    'counter_sale_lines',
    'counter_sale_payments',
    'counter_sales',
    'coupon_usages',
    'coupons',
    'goods_receipt_costs',
    'goods_receipt_line_costs',
    'goods_receipt_lines',
    'goods_receipts',
    'notifications',
    'order_admin_notes',
    'order_items',
    'order_status_history',
    'orders',
    'otp_requests',
    'page_translations',
    'pages',
    'payment_methods',
    'product_categories',
    'product_images',
    'product_option_types',
    'product_option_values',
    'product_specs',
    'product_translations',
    'product_variants',
    'products',
    'reservations',
    'site_settings',
    'size_guides',
    'stock_movement_costs',
    'stock_movements',
    'stocktake_line_snapshots',
    'stocktake_lines',
    'stocktake_opening_costs',
    'stocktake_resolutions',
    'stocktakes',
    'store_settings',
    'suppliers',
    'users',
    'variant_barcodes',
    'variant_costs',
    'variant_option_values',
    'wishlists'
  ];
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY v_tables LOOP
    EXECUTE format(
      'ALTER TABLE public.%I ADD COLUMN store_id uuid NOT NULL DEFAULT %L REFERENCES public.stores(id)',
      v_tbl,
      '00000000-0000-4000-8000-000000000001'
    );
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable()',
      'trg_' || v_tbl || '_guard_store_id',
      v_tbl
    );
  END LOOP;
END
$$;

-- Seed default store counter from any existing counter sales.
INSERT INTO public.store_counters (store_id, counter_key, last_value)
VALUES (
  '00000000-0000-4000-8000-000000000001',
  'counter_sale_number',
  COALESCE((SELECT MAX(sale_number) FROM public.counter_sales), 0)
)
ON CONFLICT (store_id, counter_key) DO NOTHING;
