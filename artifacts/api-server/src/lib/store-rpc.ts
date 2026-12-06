import { FIRST_STORE_ID } from "./store-scope";

/**
 * RPC registry (design note t3-api-store-scoping.md §2.3). `true`: the function is safe for any store
 * because the request's service-role client sends `x-store-id` (getAdminSupabase) and the database
 * scopes writes to that store. `false`: the function reads or writes all stores under the service role, so
 * only the first store may call it; any other store gets an error instead of the first store's data.
 */
const STORE_AWARE: Record<string, boolean> = {
  decrement_order_stock: true,
  decrement_stock_safe: true,
  increment_stock: true,
  set_product_stock_safe: true,
  set_order_delivery_fee: true,
  set_user_role: true,
  fulfil_reservation: true,
  post_counter_sale: true,
  post_pending_counter_sale: true,
  post_goods_receipt: true,
  post_stocktake: true,
  reverse_goods_receipt: true,
  void_counter_sale: true,
  create_reservation: true,
  record_reservation_payment: true,
  update_reservation_price: true,
  release_reservation: true,
  set_order_status: true,
  admin_duplicate_product: true,
  admin_reorder_brands: true,
  admin_save_bundle: true,
  admin_save_category: true,
  admin_save_product: true,
  // Per-store auth functions (auth thread): they take the store in their signature.
  consume_otp_attempt: true,
  request_otp_code: true,
  find_auth_user_id_by_email: true,
  // Report and lookup functions still read all stores under the service role (DB thread ships filtered versions).
  find_auth_user_by_phone: false,
  get_dashboard_summary: false,
  get_dead_stock_signals: false,
  get_low_stock_signals: false,
  get_margin_report: false,
  get_reorder_suggestions: false,
  get_store_metrics_orders: false,
  search_products: false,
};

export class RpcNotStoreAwareError extends Error {
  constructor(fn: string) {
    super(`RPC ${fn} is not store-aware yet`);
  }
}

/** True when `fn` may run for `storeId`. Unknown function names are refused. */
export function rpcAllowedForStore(fn: string, storeId: string): boolean {
  const aware = STORE_AWARE[fn];
  if (aware === undefined) return false;
  return aware || storeId === FIRST_STORE_ID;
}

export function assertRpcAllowed(fn: string, storeId: string): void {
  if (!rpcAllowedForStore(fn, storeId)) throw new RpcNotStoreAwareError(fn);
}
