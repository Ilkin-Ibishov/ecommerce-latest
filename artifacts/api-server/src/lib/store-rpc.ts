import { FIRST_STORE_ID } from "./store-scope";

/**
 * RPC registry (design note t3-api-store-scoping.md §2.3). `true`: the function is safe for any store
 * because the request's service-role client sends `x-store-id` (getAdminSupabase) and the database
 * scopes writes to that store. `false`: the function reads or writes all stores under the service role, so
 * only the first store may call it; any other store gets an error instead of the first store's data.
 */
const STORE_AWARE: Record<string, boolean> = {
  decrement_stock_safe: true,
  place_order: true,
  increment_stock: true,
  set_product_stock_safe: true,
  set_order_delivery_fee: true,
  set_user_role: true,
  // #537 (rbac-v1.md §7, §8): every RBAC function reads and writes only default_store_id() (the request's store) and
  // calls assert_row_in_store on the user ids it is given.
  has_permission: true,
  get_team_access: true,
  require_permission: true,
  create_store_role: true,
  save_store_role: true,
  delete_store_role: true,
  assign_store_role: true,
  // #656 part 2: calls only its allow-list of the store-aware money and stock functions below, then writes the audit
  // line in default_store_id(), in the same transaction.
  run_audited: true,
  // #652: reads one row's name in default_store_id() only (the log label a delete route keeps).
  audit_entity_label: true,
  change_team_member: true,
  // #542: the §11.2 check for a rename or an invite resend; reads only default_store_id().
  rbac_assert_team_change: true,
  fulfil_reservation: true,
  post_counter_sale: true,
  post_pending_counter_sale: true,
  post_goods_receipt: true,
  post_stocktake: true,
  // S4 WP3: both call assert_row_in_store or read through store_api_scope.
  stocktake_uncounted: true,
  get_loss_report: true,
  reverse_goods_receipt: true,
  // Goods receipt page: each reads and writes only default_store_id() under store_api_scope.
  add_goods_receipt_line: true,
  last_purchase_costs: true,
  receipt_landed_costs: true,
  goods_receipt_totals: true,
  copy_reversed_goods_receipt: true,
  void_counter_sale: true,
  // S6: record_counter_debt_entry calls assert_row_in_store on the customer first; the two debt readers and the
  // settings reader read only the request's own store (default_store_id()), whatever store id is passed.
  record_counter_debt_entry: true,
  // Audit M1: reads the entry only in default_store_id() and calls assert_row_in_store on it first.
  reverse_counter_debt_entry: true,
  withdraw_counter_sale: true,
  counter_customer_debts: true,
  counter_store_open_debt: true,
  counter_settings_effective: true,
  create_reservation: true,
  record_reservation_payment: true,
  update_reservation_price: true,
  release_reservation: true,
  set_order_status: true,
  // S4 audit finding 6: calls assert_row_in_store on the order first, then the two functions above.
  set_order_status_with_fee: true,
  // S4 courier unit actions: each calls assert_row_in_store on the order line first.
  receive_courier_units: true,
  mark_courier_units_not_returned: true,
  waive_courier_owed: true,
  // S9 manual orders: each calls assert_row_in_store on the order (or the acting user) first.
  place_manual_order: true,
  edit_order: true,
  log_order_call: true,
  record_order_transfer: true,
  void_order_transfer: true,
  // S13 gift boxes: each calls assert_row_in_store on the box product or the batch first.
  save_bundle: true,
  plan_assembly_batch: true,
  confirm_assembly: true,
  damage_assembly_part: true,
  end_assembly_batch: true,
  break_bundles: true,
  // S10 delivery: each calls assert_row_in_store on the order or user first, or works only in default_store_id().
  place_order_with_delivery: true,
  place_recipient_order: true,
  place_manual_order_with_delivery: true,
  edit_order_with_delivery: true,
  // #499: calls assert_row_in_store on the order and the acting user first.
  edit_packed_order: true,
  save_delivery_method: true,
  // #506, #508: both read only default_store_id().
  delivery_method_windows: true,
  delivery_day_options: true,
  // #501: each calls assert_row_in_store on the user and works only in that user's store.
  save_customer_address: true,
  set_default_customer_address: true,
  delete_customer_address: true,
  // #504: both assert the order's store first.
  change_order_address: true,
  courier_fix_pin: true,
  // #614: both assert the order's and actor's store and check orders.manage.
  set_order_delivery_window: true,
  confirm_order_with_window: true,
  add_delivery_preset: true,
  assign_order_courier: true,
  assign_order_carrier: true,
  set_self_delivered: true,
  hand_order_to_carrier: true,
  // #496: each asserts the order's store first, then set_order_status; the limit reads the store passed in.
  record_delivery_attempt: true,
  redeliver_order: true,
  cancel_failed_delivery: true,
  // #497: asserts the order's store first, then set_order_status.
  cancel_order: true,
  // #498: asserts the three users' store, then works only on that store's orders.
  reassign_courier_orders: true,
  delivery_max_attempts: true,
  self_delivery_enabled: true,
  staff_earnings_enabled: true,
  courier_set_order_status: true,
  // S16 review A7: S7 pickup hand-over; asserts the order's store first, then set_order_status. It was missing here,
  // so every pickup hand-over answered 500.
  set_pickup_order_delivered: true,
  set_order_courier_note: true,
  delivery_cities: true,
  admin_duplicate_product: true,
  admin_reorder_brands: true,
  admin_save_category: true,
  admin_reorder_categories: true,
  admin_delete_category: true,
  customer_can_review: true,
  category_product_counts: true,
  // #658: counts one store's products as plan limits count them; the caller passes its own store, and a store_api
  // client reads only its store (SECURITY INVOKER under store_api_scope).
  plan_product_count: true,
  admin_save_product: true,
  // S3 cost RPCs: both call assert_row_in_store on the variant first.
  correct_variant_cost: true,
  set_opening_cost: true,
  // Per-store auth functions (auth thread): they take the store in their signature.
  consume_otp_attempt: true,
  request_otp_code: true,
  find_auth_user_id_by_email: true,
  // Password sign-in: the two throttle functions take the store in their signature; revoke_user_sessions is called
  // only with a user the route first found in the request's store.
  password_login_blocked_until: true,
  password_login_record: true,
  revoke_user_sessions: true,
  // IP block (Ilkin 2026-12-14): both take the IP in their signature, return only allowed/blocked flags and
  // write rows under the store passed in; the count across stores is the point of the block.
  auth_ip_blocked: true,
  otp_ip_gate: true,
  get_dashboard_summary: true,
  get_dead_stock_signals: true,
  get_low_stock_signals: true,
  get_margin_report: true,
  delivery_service_cost: true,
  get_reorder_suggestions: true,
  get_store_metrics_orders: true,
  // S7 till close, cash movements and courier hand-overs: each reads and writes only default_store_id() and calls
  // assert_row_in_store on every row id it is given (the user, the close, the movement, the courier, the orders).
  cash_box_state: true,
  start_cash_box: true,
  record_cash_count: true,
  close_cash_box: true,
  approve_cash_close: true,
  record_cash_movement: true,
  reverse_cash_movement: true,
  courier_orders_to_settle: true,
  courier_cash_debts: true,
  courier_held_summary: true,
  record_courier_handover: true,
  confirm_courier_handover: true,
  reopen_courier_handover: true,
  write_off_courier_debt: true,
  // S11 returns: each reads and writes only default_store_id(); the plan calls assert_row_in_store on the sale or
  // order, approve and reject call it on the return, and the source lookup finds a sale or order only in that store.
  customer_return_source: true,
  preview_customer_return: true,
  create_customer_return: true,
  customer_return_json: true,
  approve_customer_return: true,
  reject_customer_return: true,
  // S8 money page: each reads and writes only default_store_id(), checks the caller's permission there (RBAC F3; the
  // old money_role check is gone) and calls assert_row_in_store on every row id it is given (the expense, the payout,
  // the bank movement).
  money_summary: true,
  money_activity: true,
  record_expense: true,
  reverse_expense: true,
  bank_state: true,
  start_bank: true,
  set_bank_commission: true,
  record_bank_payout: true,
  reverse_bank_payout: true,
  record_bank_movement: true,
  reverse_bank_movement: true,
  record_bank_check: true,
  // #349 exchange: exchange_needs reads only default_store_id(); post_return_by_exchange asserts the return's store
  // and finds the new sale by number only in default_store_id().
  exchange_needs: true,
  post_return_by_exchange: true,
  search_products: true,
  // The till's search: reads only default_store_id().
  counter_lookup: true,
  // TILL-1: the till's left menu and its lists; reads only default_store_id().
  counter_catalog: true,
  // #754 Phase 4: atomic default variant switch (store-scoped via assert_row_in_store).
  set_default_variant: true,
  // #785: one-transaction variant edit (assert_row_in_store on the variant) and matrix create (admin_save_product,
  // then rows in that product's store only).
  admin_update_variant: true,
  admin_create_product_with_variants: true,
  // #785: asserts the user's store, then works only on current_store_id() cart rows.
  merge_guest_cart: true,
  // #785 US-5: assert_row_in_store on the variant, then history checks and the delete in that store only.
  admin_delete_variant: true,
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
