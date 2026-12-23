/**
 * #539 F3 (docs/design-notes/rbac-v1.md §9.1, §9.3, Appendix B; S44): DB function → the permission it checks.
 *
 * Each entry equals the function's `COMMENT ON FUNCTION … IS 'perm:<expr>'` in the database. The pgTAP test
 * `supabase/tests/rbac_rpc_comments.test.sql` compares the comments with an embedded copy of this list, and the unit
 * test `tests/unit/rpc-permissions.test.ts` checks that the copy equals this file. Change all three together.
 *
 * Expression syntax (as the route registry): "a|b" any of, "a+b" all of, "OWNER" owner only.
 * The actor is a parameter (p_actor, p_actor_id, p_session_user) or a column of the row (triggers); never auth.uid().
 * Missing a required key raises RB001 (403 missing_permission); OWNER raises RB002 (403 owner_only).
 *
 * Outcome-only entries: set_order_status, trg_counter_box_line_check and trg_reservation_box_price_check refuse no
 * actor for lacking the key; the key lifts a rule (§4.3): cancel an order on its way (DL044), sell or hold a gift box
 * below its price (ST137). Other functions with an outcome branch (pending vs direct, §10.2) need the key named here
 * and branch on a second key inside: see the notes.
 */
export const RPC_PERMISSIONS: Record<string, string> = {
  // Roles and team (F1, #537).
  create_store_role: "OWNER",
  save_store_role: "OWNER",
  delete_store_role: "OWNER",
  assign_store_role: "employees.manage",
  change_team_member: "employees.manage",

  // Money page. record_expense: without money.out only a cash expense of today (ST170).
  bank_state: "money.view",
  money_activity: "money.view",
  money_summary: "money.view",
  record_bank_check: "money.manage",
  record_bank_movement: "money.manage",
  record_bank_payout: "money.manage",
  start_bank: "money.manage",
  reverse_bank_movement: "money.out",
  reverse_bank_payout: "money.out",
  reverse_expense: "money.out",
  set_bank_commission: "OWNER",
  record_expense: "counter.manage|money.out",
  // Payment channels & commission rates (#407 PR 3).
  list_payment_channels: "counter.view|orders.view|money.view",
  create_payment_channels: "OWNER",
  update_payment_channel: "OWNER",
  add_payment_channel_rate: "OWNER",
  payment_channel_rate_history: "OWNER",
  set_installment_default: "OWNER",

  // Till cash box. cash_box_state: full totals only with money.view (blind count otherwise).
  // close_cash_box: more than 5 AZN off waits for approval unless money.manage.
  cash_box_state: "counter.view",
  record_cash_count: "counter.manage",
  close_cash_box: "counter.manage",
  approve_cash_close: "money.manage",
  start_cash_box: "money.manage",
  record_cash_movement: "counter.manage",
  reverse_cash_movement: "money.out",

  // Courier cash. record_courier_handover: confirmed at once only with money.manage, else waiting_owner.
  record_courier_handover: "counter.manage",
  confirm_courier_handover: "money.manage",
  reopen_courier_handover: "money.manage",
  write_off_courier_debt: "money.out",
  courier_orders_to_settle: "counter.view",
  mark_courier_units_not_returned: "money.manage",
  waive_courier_owed: "money.out",

  // Till sales. post_counter_sale: seller limits apply unless discounts.override (needs_owner, ST083, ST093).
  // void_counter_sale: also the cashier's own sale waiting for approval (withdraw_counter_sale calls it).
  // record_counter_debt_entry: a repayment needs counter.manage, a write-off money.out.
  post_counter_sale: "counter.manage",
  post_pending_counter_sale: "discounts.override",
  installment_quote: "counter.view|counter.manage",
  void_counter_sale: "refunds.approve",
  withdraw_counter_sale: "counter.manage",
  record_counter_debt_entry: "counter.manage|money.out",
  reverse_counter_debt_entry: "money.out",
  trg_counter_box_line_check: "discounts.override",

  // Returns: posted at once only with refunds.approve (else needs_owner); without it an exchange is own-only.
  create_customer_return: "orders.manage|counter.manage",
  preview_customer_return: "orders.manage|counter.manage",
  post_return_by_exchange: "orders.manage|counter.manage",
  approve_customer_return: "refunds.approve",
  reject_customer_return: "refunds.approve",

  // Orders. record_delivery_attempt: the courier carrying the order needs no key.
  // Overrides need orders.cancel (S28): address after dispatch (OR015), redeliver beyond the limit (DL033),
  // move an order on its way (DL044).
  cancel_order: "orders.cancel",
  cancel_failed_delivery: "orders.cancel",
  change_order_address: "orders.manage",
  reassign_courier_orders: "orders.manage",
  record_delivery_attempt: "orders.manage",
  redeliver_order: "orders.manage",
  set_order_status: "orders.cancel",
  set_pickup_order_delivered: "orders.manage",
  set_self_delivered: "orders.manage",
  set_order_delivery_fee: "orders.delivery_fee",
  set_order_status_with_fee: "orders.delivery_fee",

  // Stock and gift boxes.
  reverse_goods_receipt: "stock.adjust",
  correct_variant_cost: "products.manage+money.view",
  trg_reservation_box_price_check: "discounts.override",
  confirm_assembly: "stock.manage",
  damage_assembly_part: "stock.manage",
  end_assembly_batch: "stock.adjust",
  plan_assembly_batch: "stock.adjust",
  break_gift_boxes: "stock.adjust",
  save_gift_box: "products.manage",
};
