-- T2 PR 4a: a store_api request can never write a row outside its own store, even from inside a
-- SECURITY DEFINER function (those run as the table owner and skip RLS).
-- Callers other than store_api (service_role, migrations, triggers fired by Auth) are unchanged.

CREATE FUNCTION public.trg_guard_store_api_write()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
declare
  v_store uuid;
begin
  if (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') is distinct from 'store_api' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    v_store := old.store_id;
  else
    v_store := new.store_id;
  end if;
  if v_store is distinct from public.current_store_id() then
    raise exception 'store_api write outside its store' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

REVOKE ALL ON FUNCTION public.trg_guard_store_api_write() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_admin_inbox_seen_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.admin_inbox_seen
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_audit_log_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.audit_log
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_banners_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.banners
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_brand_entries_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.brand_entries
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_bundle_lines_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.bundle_lines
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_bundles_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.bundles
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_cart_items_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.cart_items
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_categories_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_category_translations_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.category_translations
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_comments_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.comments
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_counter_sale_lines_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.counter_sale_lines
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_counter_sale_payments_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.counter_sale_payments
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_counter_sales_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.counter_sales
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_coupon_usages_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.coupon_usages
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_coupons_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.coupons
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_goods_receipt_costs_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.goods_receipt_costs
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_goods_receipt_line_costs_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.goods_receipt_line_costs
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_goods_receipt_lines_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.goods_receipt_lines
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_goods_receipts_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.goods_receipts
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_notifications_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_order_admin_notes_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.order_admin_notes
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_order_items_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_order_status_history_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.order_status_history
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_orders_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_otp_requests_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.otp_requests
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_page_translations_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.page_translations
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_pages_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.pages
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_payment_methods_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.payment_methods
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_product_categories_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.product_categories
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_product_images_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.product_images
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_product_option_types_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.product_option_types
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_product_option_values_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.product_option_values
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_product_specs_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.product_specs
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_product_translations_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.product_translations
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_product_variants_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_products_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_reservations_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_site_settings_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.site_settings
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_size_guides_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.size_guides
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_stock_movement_costs_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.stock_movement_costs
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_stock_movements_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.stock_movements
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_stocktake_line_snapshots_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.stocktake_line_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_stocktake_lines_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.stocktake_lines
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_stocktake_opening_costs_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.stocktake_opening_costs
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_stocktake_resolutions_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.stocktake_resolutions
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_stocktakes_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.stocktakes
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_store_settings_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.store_settings
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_suppliers_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.suppliers
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_users_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_variant_barcodes_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.variant_barcodes
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_variant_costs_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.variant_costs
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_variant_option_values_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.variant_option_values
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

CREATE TRIGGER trg_wishlists_store_api_guard BEFORE INSERT OR UPDATE OR DELETE ON public.wishlists
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
