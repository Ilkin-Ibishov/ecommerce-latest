import { config } from "./config";
import { DEFAULT_STORE_ID } from "@workspace/common";
// Store tables made after T1 that routes read and write through storeDb() (S6 till payments, S7 cash box lists,
// S10 delivery methods, S13 gift boxes, S11 returns, #501 address book, #496 delivery attempts, #497 cancellations, #536 staff invites, #537 store roles, #578 till favourites, #506 closed days, #508 slots, #614 window changes, #287 gift orders, #939 cost corrections read on the product page). Each has store_id, RLS and a store_isolation policy in its own
// migration.
export const STORE_SCOPED_TABLES_AFTER_T1: readonly string[] = [
  "assembly_batches", "assembly_breaks", "assembly_confirms", "assembly_losses", "bundle_parts",
  "cash_closes", "cash_movements", "counter_customers", "counter_debt_entries", "counter_favorites", "counter_settings",
  "courier_handovers", "customer_addresses", "customer_returns", "delivery_closed_days",
  "delivery_method_cities", "delivery_methods", "delivery_slots", "order_address_changes", "order_cancellations", "order_delivery_attempts", "order_failed_cancels", "order_recipients", "order_transfers", "order_window_changes",
  "sale_attribution_changes", "sale_line_parts", "staff_invites", "store_role_permissions", "store_roles", "variant_cost_corrections",
];
// Tables that carry store_id (T1 migration 20261206130100_t1_add_store_id_columns.sql), plus the ones above.
// storeDb() refuses any table not listed here. tests/unit/store-scope-list.test.ts keeps this list
// equal to the migration, so a new store_id table cannot be forgotten.
export const STORE_SCOPED_TABLES: readonly string[] = [
  "admin_inbox_seen",
  "audit_log",
  "banners",
  "brand_entries",
  "bundle_lines",
  "bundles",
  "cart_items",
  "categories",
  "category_translations",
  "comments",
  "counter_sale_lines",
  "counter_sale_payments",
  "counter_sales",
  "coupon_usages",
  "coupons",
  "goods_receipt_costs",
  "goods_receipt_line_costs",
  "goods_receipt_lines",
  "goods_receipts",
  "notifications",
  "order_admin_notes",
  "order_items",
  "order_status_history",
  "orders",
  "otp_requests",
  "page_translations",
  "pages",
  "payment_methods",
  "product_categories",
  "product_images",
  "product_option_types",
  "product_option_values",
  "product_specs",
  "product_translations",
  "product_variants",
  "products",
  "reservations",
  "site_settings",
  "size_guides",
  "stock_movement_costs",
  "stock_movements",
  "stocktake_line_snapshots",
  "stocktake_lines",
  "stocktake_opening_costs",
  "stocktake_resolutions",
  "stocktakes",
  "store_settings",
  "suppliers",
  "users",
  "variant_barcodes",
  "variant_costs",
  "variant_option_values",
  "wishlists",
  ...STORE_SCOPED_TABLES_AFTER_T1,
];

/** The first store (T1 backfill id). Non-production fallback and the only store RPCs without p_store_id may serve. */
export const FIRST_STORE_ID = DEFAULT_STORE_ID;

/**
 * The request's store id. storeContext always sets it when a store resolves. When `ALLOW_DEFAULT_STORE`
 * is explicitly enabled outside production, a request that bypassed the middleware falls back to the first store.
 */
export function storeIdOf(req: { store?: { id: string } }): string {
  if (req.store) return req.store.id;
  if (config.allowDefaultStore) return FIRST_STORE_ID;
  throw new Error("storeContext middleware did not run");
}

/** Views with no store_id column. storeDb allows select only; callers filter by ids read from store-scoped rows. */
export const ID_KEYED_VIEW_NAMES: readonly string[] = ["product_variant_public_availability", "product_variant_availability"];

/** Views that expose a store_id column: storeDb filters them like tables. reservations_view needs the DB thread's store_id column; order_courier_balances is S4, order_marks S9, order_aged_holds #440. */
export const STORE_SCOPED_VIEW_NAMES: readonly string[] = ["reservations_view", "order_courier_balances", "order_marks", "order_aged_holds"];
