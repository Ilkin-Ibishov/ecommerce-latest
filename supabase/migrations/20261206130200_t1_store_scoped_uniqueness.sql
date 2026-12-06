-- Shared Multi-Tenancy T1 (3/4): store-scoped PKs, 13 store-scoped unique keys,
-- and composite (store_id, id) unique constraints on all 17 parent tables.
-- Design note: docs/design-notes/shared-multi-tenancy-t1.md

-- 1. Single-store settings & payment_methods PK updates
ALTER TABLE public.store_settings
  DROP CONSTRAINT store_settings_pkey,
  ADD CONSTRAINT store_settings_pkey PRIMARY KEY (store_id, key);

ALTER TABLE public.counter_sale_payments
  DROP CONSTRAINT counter_sale_payments_method_fkey;

ALTER TABLE public.payment_methods
  DROP CONSTRAINT payment_methods_pkey,
  ADD CONSTRAINT payment_methods_pkey PRIMARY KEY (store_id, code);

ALTER TABLE public.counter_sale_payments
  ADD CONSTRAINT counter_sale_payments_method_fkey
  FOREIGN KEY (store_id, method) REFERENCES public.payment_methods(store_id, code);

ALTER TABLE public.site_settings
  ADD CONSTRAINT site_settings_store_id_key UNIQUE (store_id);

-- 2. 13 store-scoped unique indexes & constraints
DROP INDEX public.idx_brand_entries_name_lower;
CREATE UNIQUE INDEX idx_brand_entries_name_lower
  ON public.brand_entries USING btree (store_id, lower(name));

ALTER TABLE public.categories
  DROP CONSTRAINT categories_slug_key,
  ADD CONSTRAINT categories_store_slug_key UNIQUE (store_id, slug);

ALTER TABLE public.counter_sales
  DROP CONSTRAINT counter_sales_sale_number_key,
  ADD CONSTRAINT counter_sales_store_sale_number_key UNIQUE (store_id, sale_number);

ALTER TABLE public.coupons
  DROP CONSTRAINT coupons_code_key,
  ADD CONSTRAINT coupons_store_code_key UNIQUE (store_id, code);

ALTER TABLE public.goods_receipts
  DROP CONSTRAINT goods_receipts_receipt_number_key,
  ADD CONSTRAINT goods_receipts_store_receipt_number_key UNIQUE (store_id, receipt_number);

ALTER TABLE public.pages
  DROP CONSTRAINT pages_slug_key,
  ADD CONSTRAINT pages_store_slug_key UNIQUE (store_id, slug);

ALTER TABLE public.product_variants
  DROP CONSTRAINT product_variants_sku_key,
  ADD CONSTRAINT product_variants_store_sku_key UNIQUE (store_id, sku);

ALTER TABLE public.products
  DROP CONSTRAINT products_sku_key,
  DROP CONSTRAINT products_slug_key,
  ADD CONSTRAINT products_store_sku_key UNIQUE (store_id, sku),
  ADD CONSTRAINT products_store_slug_key UNIQUE (store_id, slug);

ALTER TABLE public.reservations
  DROP CONSTRAINT reservations_reservation_number_key,
  ADD CONSTRAINT reservations_store_reservation_number_key UNIQUE (store_id, reservation_number);

ALTER TABLE public.stocktakes
  DROP CONSTRAINT stocktakes_stocktake_number_key,
  ADD CONSTRAINT stocktakes_store_stocktake_number_key UNIQUE (store_id, stocktake_number);

DROP INDEX public.idx_single_posted_opening_stocktake;
CREATE UNIQUE INDEX idx_single_posted_opening_stocktake
  ON public.stocktakes USING btree (store_id)
  WHERE (is_opening_count = true AND status = 'posted'::text);

ALTER TABLE public.users
  DROP CONSTRAINT users_phone_key,
  ADD CONSTRAINT users_store_phone_key UNIQUE (store_id, phone);

-- 3. Composite (store_id, id) unique constraints on all 17 referenced parent tables
ALTER TABLE public.bundles ADD CONSTRAINT bundles_store_id_id_key UNIQUE (store_id, id);
ALTER TABLE public.categories ADD CONSTRAINT categories_store_id_id_key UNIQUE (store_id, id);
ALTER TABLE public.counter_sales ADD CONSTRAINT counter_sales_store_id_id_key UNIQUE (store_id, id);
ALTER TABLE public.coupons ADD CONSTRAINT coupons_store_id_id_key UNIQUE (store_id, id);
ALTER TABLE public.goods_receipt_lines ADD CONSTRAINT goods_receipt_lines_store_id_id_key UNIQUE (store_id, id);
ALTER TABLE public.goods_receipts ADD CONSTRAINT goods_receipts_store_id_id_key UNIQUE (store_id, id);
ALTER TABLE public.orders ADD CONSTRAINT orders_store_id_id_key UNIQUE (store_id, id);
ALTER TABLE public.pages ADD CONSTRAINT pages_store_id_id_key UNIQUE (store_id, id);
ALTER TABLE public.product_option_types ADD CONSTRAINT product_option_types_store_id_id_key UNIQUE (store_id, id);
ALTER TABLE public.product_option_values ADD CONSTRAINT product_option_values_store_id_id_key UNIQUE (store_id, id);
ALTER TABLE public.product_variants ADD CONSTRAINT product_variants_store_id_id_key UNIQUE (store_id, id);
ALTER TABLE public.products ADD CONSTRAINT products_store_id_id_key UNIQUE (store_id, id);
ALTER TABLE public.stock_movements ADD CONSTRAINT stock_movements_store_id_id_key UNIQUE (store_id, id);
ALTER TABLE public.stocktake_lines ADD CONSTRAINT stocktake_lines_store_id_id_key UNIQUE (store_id, id);
ALTER TABLE public.stocktakes ADD CONSTRAINT stocktakes_store_id_id_key UNIQUE (store_id, id);
ALTER TABLE public.suppliers ADD CONSTRAINT suppliers_store_id_id_key UNIQUE (store_id, id);
ALTER TABLE public.users ADD CONSTRAINT users_store_id_id_key UNIQUE (store_id, id);
