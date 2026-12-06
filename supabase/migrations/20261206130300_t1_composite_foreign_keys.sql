-- Shared Multi-Tenancy T1 (4/4): replace all remaining 73 public.* foreign keys
-- with composite (store_id, <col>) foreign keys. Uses Postgres 15+ column-list
-- ON DELETE SET NULL (<col>) on all 7 nullable SET NULL FKs so store_id is never nulled.
-- Design note: docs/design-notes/shared-multi-tenancy-t1.md

DO $$
DECLARE
  v_fks text[][] := ARRAY[
    -- {table, constraint_name, fk_col, ref_table, on_delete}
    ARRAY['admin_inbox_seen', 'admin_inbox_seen_user_id_fkey', 'user_id', 'users', 'ON DELETE CASCADE'],
    ARRAY['audit_log', 'audit_log_actor_id_fkey', 'actor_id', 'users', 'ON DELETE SET NULL (actor_id)'],
    ARRAY['bundle_lines', 'bundle_lines_bundle_id_fkey', 'bundle_id', 'bundles', 'ON DELETE CASCADE'],
    ARRAY['bundle_lines', 'bundle_lines_variant_id_fkey', 'variant_id', 'product_variants', 'ON DELETE RESTRICT'],
    ARRAY['bundles', 'bundles_created_by_fkey', 'created_by', 'users', ''],
    ARRAY['cart_items', 'cart_items_product_id_fkey', 'product_id', 'products', 'ON DELETE CASCADE'],
    ARRAY['cart_items', 'cart_items_user_id_fkey', 'user_id', 'users', 'ON DELETE CASCADE'],
    ARRAY['cart_items', 'cart_items_variant_id_fkey', 'variant_id', 'product_variants', 'ON DELETE CASCADE'],
    ARRAY['categories', 'categories_parent_id_fkey', 'parent_id', 'categories', 'ON DELETE SET NULL (parent_id)'],
    ARRAY['category_translations', 'category_translations_category_id_fkey', 'category_id', 'categories', 'ON DELETE CASCADE'],
    ARRAY['comments', 'comments_product_id_fkey', 'product_id', 'products', 'ON DELETE CASCADE'],
    ARRAY['comments', 'comments_user_id_fkey', 'user_id', 'users', 'ON DELETE CASCADE'],
    ARRAY['counter_sale_lines', 'counter_sale_lines_bundle_id_fkey', 'bundle_id', 'bundles', 'ON DELETE RESTRICT'],
    ARRAY['counter_sale_lines', 'counter_sale_lines_sale_id_fkey', 'sale_id', 'counter_sales', 'ON DELETE RESTRICT'],
    ARRAY['counter_sale_lines', 'counter_sale_lines_variant_id_fkey', 'variant_id', 'product_variants', 'ON DELETE RESTRICT'],
    ARRAY['counter_sale_payments', 'counter_sale_payments_sale_id_fkey', 'sale_id', 'counter_sales', 'ON DELETE RESTRICT'],
    ARRAY['counter_sales', 'counter_sales_cashier_id_fkey', 'cashier_id', 'users', ''],
    ARRAY['counter_sales', 'counter_sales_posted_by_fkey', 'posted_by', 'users', ''],
    ARRAY['counter_sales', 'counter_sales_resolved_by_fkey', 'resolved_by', 'users', ''],
    ARRAY['counter_sales', 'counter_sales_voided_by_fkey', 'voided_by', 'users', ''],
    ARRAY['coupon_usages', 'coupon_usages_coupon_id_fkey', 'coupon_id', 'coupons', 'ON DELETE CASCADE'],
    ARRAY['coupon_usages', 'coupon_usages_user_id_fkey', 'user_id', 'users', 'ON DELETE CASCADE'],
    ARRAY['goods_receipt_costs', 'goods_receipt_costs_receipt_id_fkey', 'receipt_id', 'goods_receipts', 'ON DELETE CASCADE'],
    ARRAY['goods_receipt_line_costs', 'goods_receipt_line_costs_line_id_fkey', 'line_id', 'goods_receipt_lines', 'ON DELETE CASCADE'],
    ARRAY['goods_receipt_lines', 'goods_receipt_lines_receipt_id_fkey', 'receipt_id', 'goods_receipts', 'ON DELETE CASCADE'],
    ARRAY['goods_receipt_lines', 'goods_receipt_lines_variant_id_fkey', 'variant_id', 'product_variants', 'ON DELETE RESTRICT'],
    ARRAY['goods_receipts', 'goods_receipts_created_by_fkey', 'created_by', 'users', ''],
    ARRAY['goods_receipts', 'goods_receipts_posted_by_fkey', 'posted_by', 'users', ''],
    ARRAY['goods_receipts', 'goods_receipts_supplier_id_fkey', 'supplier_id', 'suppliers', 'ON DELETE SET NULL (supplier_id)'],
    ARRAY['notifications', 'notifications_user_id_fkey', 'user_id', 'users', 'ON DELETE SET NULL (user_id)'],
    ARRAY['order_admin_notes', 'order_admin_notes_order_id_fkey', 'order_id', 'orders', 'ON DELETE CASCADE'],
    ARRAY['order_items', 'order_items_order_id_fkey', 'order_id', 'orders', 'ON DELETE CASCADE'],
    ARRAY['order_items', 'order_items_product_id_fkey', 'product_id', 'products', 'ON DELETE SET NULL (product_id)'],
    ARRAY['order_items', 'order_items_variant_id_fkey', 'variant_id', 'product_variants', 'ON DELETE SET NULL (variant_id)'],
    ARRAY['order_status_history', 'order_status_history_order_id_fkey', 'order_id', 'orders', 'ON DELETE CASCADE'],
    ARRAY['orders', 'orders_coupon_id_fkey', 'coupon_id', 'coupons', ''],
    ARRAY['orders', 'orders_user_id_fkey', 'user_id', 'users', ''],
    ARRAY['page_translations', 'page_translations_page_id_fkey', 'page_id', 'pages', 'ON DELETE CASCADE'],
    ARRAY['product_categories', 'product_categories_category_id_fkey', 'category_id', 'categories', 'ON DELETE CASCADE'],
    ARRAY['product_categories', 'product_categories_product_id_fkey', 'product_id', 'products', 'ON DELETE CASCADE'],
    ARRAY['product_images', 'product_images_product_id_fkey', 'product_id', 'products', 'ON DELETE CASCADE'],
    ARRAY['product_option_types', 'product_option_types_product_id_fkey', 'product_id', 'products', 'ON DELETE CASCADE'],
    ARRAY['product_option_values', 'product_option_values_option_type_id_fkey', 'option_type_id', 'product_option_types', 'ON DELETE CASCADE'],
    ARRAY['product_specs', 'product_specs_product_id_fkey', 'product_id', 'products', 'ON DELETE CASCADE'],
    ARRAY['product_translations', 'product_translations_product_id_fkey', 'product_id', 'products', 'ON DELETE CASCADE'],
    ARRAY['product_variants', 'product_variants_product_id_fkey', 'product_id', 'products', 'ON DELETE CASCADE'],
    ARRAY['reservations', 'reservations_created_by_fkey', 'created_by', 'users', ''],
    ARRAY['reservations', 'reservations_fulfilled_by_fkey', 'fulfilled_by', 'users', ''],
    ARRAY['reservations', 'reservations_released_by_fkey', 'released_by', 'users', ''],
    ARRAY['reservations', 'reservations_variant_id_fkey', 'variant_id', 'product_variants', 'ON DELETE RESTRICT'],
    ARRAY['size_guides', 'size_guides_category_id_fkey', 'category_id', 'categories', 'ON DELETE CASCADE'],
    ARRAY['stock_movement_costs', 'stock_movement_costs_movement_id_fkey', 'movement_id', 'stock_movements', 'ON DELETE CASCADE'],
    ARRAY['stock_movement_costs', 'stock_movement_costs_variant_id_fkey', 'variant_id', 'product_variants', 'ON DELETE CASCADE'],
    ARRAY['stock_movements', 'stock_movements_actor_id_fkey', 'actor_id', 'users', ''],
    ARRAY['stock_movements', 'stock_movements_variant_id_fkey', 'variant_id', 'product_variants', 'ON DELETE RESTRICT'],
    ARRAY['stocktake_line_snapshots', 'stocktake_line_snapshots_line_id_fkey', 'line_id', 'stocktake_lines', 'ON DELETE CASCADE'],
    ARRAY['stocktake_lines', 'stocktake_lines_counter_id_fkey', 'counter_id', 'users', ''],
    ARRAY['stocktake_lines', 'stocktake_lines_stocktake_id_fkey', 'stocktake_id', 'stocktakes', 'ON DELETE CASCADE'],
    ARRAY['stocktake_lines', 'stocktake_lines_variant_id_fkey', 'variant_id', 'product_variants', 'ON DELETE RESTRICT'],
    ARRAY['stocktake_opening_costs', 'stocktake_opening_costs_stocktake_id_fkey', 'stocktake_id', 'stocktakes', 'ON DELETE CASCADE'],
    ARRAY['stocktake_opening_costs', 'stocktake_opening_costs_variant_id_fkey', 'variant_id', 'product_variants', 'ON DELETE CASCADE'],
    ARRAY['stocktake_resolutions', 'stocktake_resolutions_chosen_line_id_fkey', 'chosen_line_id', 'stocktake_lines', 'ON DELETE SET NULL (chosen_line_id)'],
    ARRAY['stocktake_resolutions', 'stocktake_resolutions_resolved_by_fkey', 'resolved_by', 'users', ''],
    ARRAY['stocktake_resolutions', 'stocktake_resolutions_stocktake_id_fkey', 'stocktake_id', 'stocktakes', 'ON DELETE CASCADE'],
    ARRAY['stocktake_resolutions', 'stocktake_resolutions_variant_id_fkey', 'variant_id', 'product_variants', 'ON DELETE CASCADE'],
    ARRAY['stocktakes', 'stocktakes_created_by_fkey', 'created_by', 'users', ''],
    ARRAY['stocktakes', 'stocktakes_posted_by_fkey', 'posted_by', 'users', ''],
    ARRAY['variant_barcodes', 'variant_barcodes_variant_id_fkey', 'variant_id', 'product_variants', 'ON DELETE CASCADE'],
    ARRAY['variant_costs', 'variant_costs_variant_id_fkey', 'variant_id', 'product_variants', 'ON DELETE CASCADE'],
    ARRAY['variant_option_values', 'variant_option_values_option_value_id_fkey', 'option_value_id', 'product_option_values', 'ON DELETE CASCADE'],
    ARRAY['variant_option_values', 'variant_option_values_variant_id_fkey', 'variant_id', 'product_variants', 'ON DELETE CASCADE'],
    ARRAY['wishlists', 'wishlists_product_id_fkey', 'product_id', 'products', 'ON DELETE CASCADE'],
    ARRAY['wishlists', 'wishlists_user_id_fkey', 'user_id', 'users', 'ON DELETE CASCADE']
  ];
  v_fk text[];
BEGIN
  FOREACH v_fk SLICE 1 IN ARRAY v_fks LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', v_fk[1], v_fk[2]);
    EXECUTE format(
      'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (store_id, %I) REFERENCES public.%I (store_id, id) %s',
      v_fk[1], v_fk[2], v_fk[3], v_fk[4], v_fk[5]
    );
  END LOOP;
END
$$;
