import type { MessageKey } from "@/lib/i18n/messages";

export const ACTION_LABEL_KEYS: Record<string, MessageKey> = {
  add_counter_favorite: "Admin.Audit.actions.add_counter_favorite",
  add_delivery_preset: "Admin.Audit.actions.add_delivery_preset",
  add_goods_receipt_line: "Admin.Audit.actions.add_goods_receipt_line",
  add_stocktake_line: "Admin.Audit.actions.add_stocktake_line",
  adjust_stock: "Admin.Audit.actions.adjust_stock",
  adjust_stock_movement: "Admin.Audit.actions.adjust_stock_movement",
  approve_cash_close: "Admin.Audit.actions.approve_cash_close",
  approve_customer_return: "Admin.Audit.actions.approve_customer_return",
  assign_order_carrier: "Admin.Audit.actions.assign_order_carrier",
  remove_counter_favorite: "Admin.Audit.actions.remove_counter_favorite",
  resend_invite: "Admin.Audit.actions.resend_invite",
  rename_team_member: "Admin.Audit.actions.rename_team_member",
  // #542: written by the role functions in the database (create_store_role, save_store_role, delete_store_role,
  // assign_store_role, ensure_default_store_role), not by a route.
  create_store_role: "Admin.Audit.actions.create_store_role",
  update_store_role: "Admin.Audit.actions.update_store_role",
  delete_store_role: "Admin.Audit.actions.delete_store_role",
  assign_store_role: "Admin.Audit.actions.assign_store_role",
  self_delivery_auto_on: "Admin.Audit.actions.self_delivery_auto_on",
  record_delivery_attempt: "Admin.Audit.actions.record_delivery_attempt",
  redeliver_order: "Admin.Audit.actions.redeliver_order",
  cancel_failed_delivery: "Admin.Audit.actions.cancel_failed_delivery",
  reassign_order_carrier: "Admin.Audit.actions.reassign_order_carrier",
  packing_edit: "Admin.Audit.actions.packing_edit",
  assign_order_courier: "Admin.Audit.actions.assign_order_courier",
  auth_denied: "Admin.Audit.actions.auth_denied",
  bank_transfer_in: "Admin.Audit.actions.bank_transfer_in",
  bank_transfer_out: "Admin.Audit.actions.bank_transfer_out",
  break_gift_boxes: "Admin.Audit.actions.break_gift_boxes",
  bulk_delete_products: "Admin.Audit.actions.bulk_delete_products",
  bulk_flag_products: "Admin.Audit.actions.bulk_flag_products",
  cancel_assembly_batch: "Admin.Audit.actions.cancel_assembly_batch",
  cancel_restock: "Admin.Audit.actions.cancel_restock",
  cash_deposit_refund: "Admin.Audit.actions.cash_deposit_refund",
  cash_owner_take_out: "Admin.Audit.actions.cash_owner_take_out",
  cash_top_up: "Admin.Audit.actions.cash_top_up",
  change_user_role: "Admin.Audit.actions.change_user_role",
  close_assembly_batch: "Admin.Audit.actions.close_assembly_batch",
  close_cash_box: "Admin.Audit.actions.close_cash_box",
  confirm_assembly: "Admin.Audit.actions.confirm_assembly",
  confirm_courier_handover: "Admin.Audit.actions.confirm_courier_handover",
  counter_debt_repayment: "Admin.Audit.actions.counter_debt_repayment",
  counter_debt_reversal: "Admin.Audit.actions.counter_debt_reversal",
  counter_debt_write_off: "Admin.Audit.actions.counter_debt_write_off",
  copy_goods_receipt: "Admin.Audit.actions.copy_goods_receipt",
  create_banner: "Admin.Audit.actions.create_banner",
  create_brand: "Admin.Audit.actions.create_brand",
  create_bundle: "Admin.Audit.actions.create_bundle",
  create_category: "Admin.Audit.actions.create_category",
  create_counter_customer: "Admin.Audit.actions.create_counter_customer",
  create_coupon: "Admin.Audit.actions.create_coupon",
  create_customer_return: "Admin.Audit.actions.create_customer_return",
  create_delivery_method: "Admin.Audit.actions.create_delivery_method",
  create_gift_box: "Admin.Audit.actions.create_gift_box",
  create_goods_receipt: "Admin.Audit.actions.create_goods_receipt",
  create_manual_order: "Admin.Audit.actions.create_manual_order",
  create_page: "Admin.Audit.actions.create_page",
  create_product: "Admin.Audit.actions.create_product",
  create_reservation: "Admin.Audit.actions.create_reservation",
  create_stocktake: "Admin.Audit.actions.create_stocktake",
  create_supplier: "Admin.Audit.actions.create_supplier",
  create_variant: "Admin.Audit.actions.create_variant",
  damage_assembly_part: "Admin.Audit.actions.damage_assembly_part",
  deactivate_bundle: "Admin.Audit.actions.deactivate_bundle",
  delete_banner: "Admin.Audit.actions.delete_banner",
  delete_brand: "Admin.Audit.actions.delete_brand",
  delete_category: "Admin.Audit.actions.delete_category",
  delete_comment: "Admin.Audit.actions.delete_comment",
  delete_coupon: "Admin.Audit.actions.delete_coupon",
  delete_delivery_method: "Admin.Audit.actions.delete_delivery_method",
  delete_goods_receipt: "Admin.Audit.actions.delete_goods_receipt",
  delete_goods_receipt_line: "Admin.Audit.actions.delete_goods_receipt_line",
  delete_page: "Admin.Audit.actions.delete_page",
  delete_product: "Admin.Audit.actions.delete_product",
  delete_stocktake: "Admin.Audit.actions.delete_stocktake",
  delete_stocktake_line: "Admin.Audit.actions.delete_stocktake_line",
  delete_supplier: "Admin.Audit.actions.delete_supplier",
  duplicate_product: "Admin.Audit.actions.duplicate_product",
  edit_order: "Admin.Audit.actions.edit_order",
  exchange_customer_return: "Admin.Audit.actions.exchange_customer_return",
  fulfil_reservation: "Admin.Audit.actions.fulfil_reservation",
  import_products: "Admin.Audit.actions.import_products",
  log_order_call: "Admin.Audit.actions.log_order_call",
  mark_courier_units_not_returned: "Admin.Audit.actions.mark_courier_units_not_returned",
  moderate_comment: "Admin.Audit.actions.moderate_comment",
  payment_recorded: "Admin.Audit.actions.payment_recorded",
  plan_assembly_batch: "Admin.Audit.actions.plan_assembly_batch",
  post_goods_receipt: "Admin.Audit.actions.post_goods_receipt",
  post_pending_counter_sale: "Admin.Audit.actions.post_pending_counter_sale",
  post_stocktake: "Admin.Audit.actions.post_stocktake",
  receive_courier_units: "Admin.Audit.actions.receive_courier_units",
  record_bank_check: "Admin.Audit.actions.record_bank_check",
  record_bank_payout: "Admin.Audit.actions.record_bank_payout",
  record_cash_count: "Admin.Audit.actions.record_cash_count",
  record_courier_handover: "Admin.Audit.actions.record_courier_handover",
  record_expense: "Admin.Audit.actions.record_expense",
  record_order_transfer: "Admin.Audit.actions.record_order_transfer",
  record_reservation_payment: "Admin.Audit.actions.record_reservation_payment",
  reject_customer_return: "Admin.Audit.actions.reject_customer_return",
  release_reservation: "Admin.Audit.actions.release_reservation",
  remove_whatsapp_credentials: "Admin.Audit.actions.remove_whatsapp_credentials",
  reopen_courier_handover: "Admin.Audit.actions.reopen_courier_handover",
  reorder_brands: "Admin.Audit.actions.reorder_brands",
  reorder_categories: "Admin.Audit.actions.reorder_categories",
  resolve_stocktake_conflict: "Admin.Audit.actions.resolve_stocktake_conflict",
  reverse_bank_movement: "Admin.Audit.actions.reverse_bank_movement",
  reverse_bank_payout: "Admin.Audit.actions.reverse_bank_payout",
  reverse_cash_movement: "Admin.Audit.actions.reverse_cash_movement",
  reverse_expense: "Admin.Audit.actions.reverse_expense",
  reverse_goods_receipt: "Admin.Audit.actions.reverse_goods_receipt",
  send_notification: "Admin.Audit.actions.send_notification",
  set_bank_commission: "Admin.Audit.actions.set_bank_commission",
  set_counter_customer_limit: "Admin.Audit.actions.set_counter_customer_limit",
  set_delivery_fee: "Admin.Audit.actions.set_delivery_fee",
  set_stocktake_opening_costs: "Admin.Audit.actions.set_stocktake_opening_costs",
  set_whatsapp_credentials: "Admin.Audit.actions.set_whatsapp_credentials",
  start_bank: "Admin.Audit.actions.start_bank",
  start_cash_box: "Admin.Audit.actions.start_cash_box",
  update_banner: "Admin.Audit.actions.update_banner",
  update_brand: "Admin.Audit.actions.update_brand",
  update_bundle: "Admin.Audit.actions.update_bundle",
  update_category: "Admin.Audit.actions.update_category",
  update_counter_settings: "Admin.Audit.actions.update_counter_settings",
  update_coupon: "Admin.Audit.actions.update_coupon",
  update_delivery_method: "Admin.Audit.actions.update_delivery_method",
  add_delivery_closed_day: "Admin.Audit.actions.add_delivery_closed_day",
  remove_delivery_closed_day: "Admin.Audit.actions.remove_delivery_closed_day",
  add_delivery_slot: "Admin.Audit.actions.add_delivery_slot",
  update_delivery_slot: "Admin.Audit.actions.update_delivery_slot",
  delete_delivery_slot: "Admin.Audit.actions.delete_delivery_slot",
  update_gift_box: "Admin.Audit.actions.update_gift_box",
  update_goods_receipt: "Admin.Audit.actions.update_goods_receipt",
  update_goods_receipt_line: "Admin.Audit.actions.update_goods_receipt_line",
  update_notification_preferences: "Admin.Audit.actions.update_notification_preferences",
  update_order_notes: "Admin.Audit.actions.update_order_notes",
  update_order_status: "Admin.Audit.actions.update_order_status",
  update_page: "Admin.Audit.actions.update_page",
  update_product: "Admin.Audit.actions.update_product",
  update_product_price: "Admin.Audit.actions.update_product_price",
  update_reservation_price: "Admin.Audit.actions.update_reservation_price",
  update_settings: "Admin.Audit.actions.update_settings",
  update_stocktake: "Admin.Audit.actions.update_stocktake",
  update_stocktake_line: "Admin.Audit.actions.update_stocktake_line",
  update_supplier: "Admin.Audit.actions.update_supplier",
  update_variant: "Admin.Audit.actions.update_variant",
  upsert_page_translation: "Admin.Audit.actions.upsert_page_translation",
  void_counter_sale: "Admin.Audit.actions.void_counter_sale",
  void_order_transfer: "Admin.Audit.actions.void_order_transfer",
  waive_courier_owed: "Admin.Audit.actions.waive_courier_owed",
  withdraw_counter_sale: "Admin.Audit.actions.withdraw_counter_sale",
  write_off_courier_debt: "Admin.Audit.actions.write_off_courier_debt",
};

export const KNOWN_AUDIT_ACTIONS: readonly string[] = Object.keys(ACTION_LABEL_KEYS);

export const ENTITY_LABEL_KEYS: Record<string, MessageKey> = {
  assembly_batch: "Admin.Audit.entities.assembly_batch",
  bank_check: "Admin.Audit.entities.bank_check",
  bank_movement: "Admin.Audit.entities.bank_movement",
  bank_payout: "Admin.Audit.entities.bank_payout",
  bank_settings: "Admin.Audit.entities.bank_settings",
  banner: "Admin.Audit.entities.banner",
  brand: "Admin.Audit.entities.brand",
  bundle: "Admin.Audit.entities.bundle",
  cash_close: "Admin.Audit.entities.cash_close",
  cash_count: "Admin.Audit.entities.cash_count",
  cash_movement: "Admin.Audit.entities.cash_movement",
  category: "Admin.Audit.entities.category",
  comment: "Admin.Audit.entities.comment",
  counter_customer: "Admin.Audit.entities.counter_customer",
  counter_debt_entry: "Admin.Audit.entities.counter_debt_entry",
  counter_sale: "Admin.Audit.entities.counter_sale",
  counter_settings: "Admin.Audit.entities.counter_settings",
  coupon: "Admin.Audit.entities.coupon",
  courier_handover: "Admin.Audit.entities.courier_handover",
  customer_return: "Admin.Audit.entities.customer_return",
  delivery_method: "Admin.Audit.entities.delivery_method",
  delivery_schedule: "Admin.Audit.entities.delivery_schedule",
  expense: "Admin.Audit.entities.expense",
  goods_receipt: "Admin.Audit.entities.goods_receipt",
  goods_receipt_line: "Admin.Audit.entities.goods_receipt_line",
  messaging_credentials: "Admin.Audit.entities.messaging_credentials",
  notification: "Admin.Audit.entities.notification",
  order: "Admin.Audit.entities.order",
  page_translations: "Admin.Audit.entities.page_translations",
  pages: "Admin.Audit.entities.pages",
  product: "Admin.Audit.entities.product",
  product_variant: "Admin.Audit.entities.product_variant",
  reservation: "Admin.Audit.entities.reservation",
  site_settings: "Admin.Audit.entities.site_settings",
  stocktake: "Admin.Audit.entities.stocktake",
  stocktake_line: "Admin.Audit.entities.stocktake_line",
  store_role: "Admin.Audit.entities.store_role",
  store_settings: "Admin.Audit.entities.store_settings",
  supplier: "Admin.Audit.entities.supplier",
  user: "Admin.Audit.entities.user",
};

export function getAuditEntityHref(entity: string | null, entityId: string | null): string | null {
  if (!entity) return null;
  switch (entity) {
    case "product":
    case "products":
      return entityId ? `/admin/products/${entityId}/edit` : "/admin/products";
    case "order":
    case "orders":
      return entityId ? `/admin/orders/${entityId}` : "/admin/orders";
    case "page":
    case "pages":
    case "page_translations":
      return entityId ? `/admin/pages/${entityId}/edit` : "/admin/pages";
    case "stocktake":
      return entityId ? `/admin/stocktakes/${entityId}/review` : "/admin/stocktakes";
    case "goods_receipt":
      return entityId ? `/admin/receipts/${entityId}` : "/admin/receipts";
    case "counter_sale":
      return entityId ? `/admin/counter/receipt/${entityId}` : "/admin/counter/sales";
    case "category":
      return "/admin/categories";
    case "brand":
      return "/admin/brands";
    case "banner":
      return "/admin/banners";
    case "coupon":
      return "/admin/coupons";
    case "supplier":
      return "/admin/suppliers";
    case "site_settings":
      return "/admin/settings";
    case "comment":
      return "/admin/comments";
    case "bundle":
      return "/admin/bundles";
    case "user":
      return "/admin/users";
    case "reservation":
      return "/admin/reservations";
    case "notification":
      return "/admin/notifications";
    case "product_variant":
      return "/admin/inventory";
    default:
      return null;
  }
}
