import { FIRST_STORE_ID } from "./store-scope";

/**
 * RPC registry (design note t3-api-store-scoping.md §2.3). None of these functions takes a store
 * argument yet (the DB thread adds p_store_id). Until a function is flipped to `true` here, only the
 * first store may call it; any other store gets 501 instead of reading or writing the first store's data.
 */
const STORE_AWARE: Record<string, boolean> = {
  decrement_order_stock: false,
  decrement_stock_safe: false,
  find_auth_user_by_phone: false,
  fulfil_reservation: false,
  get_dashboard_summary: false,
  get_dead_stock_signals: false,
  get_low_stock_signals: false,
  get_margin_report: false,
  get_reorder_suggestions: false,
  get_store_metrics_orders: false,
  increment_stock: false,
  post_counter_sale: false,
  post_goods_receipt: false,
  post_pending_counter_sale: false,
  post_stocktake: false,
  reverse_goods_receipt: false,
  search_products: false,
  set_order_delivery_fee: false,
  set_product_stock_safe: false,
  set_user_role: false,
  void_counter_sale: false,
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
