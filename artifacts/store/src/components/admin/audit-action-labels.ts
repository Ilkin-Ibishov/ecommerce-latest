import type { MessageKey } from "@/lib/i18n/messages";

export const KNOWN_AUDIT_ACTIONS: readonly string[] = [
  "add_goods_receipt_line",
  "add_stocktake_line",
  "adjust_stock",
  "adjust_stock_movement",
  "auth_denied",
  "bulk_delete_products",
  "bulk_flag_products",
  "cancel_restock",
  "change_user_role",
  "create_banner",
  "create_brand",
  "create_bundle",
  "create_category",
  "create_coupon",
  "create_goods_receipt",
  "create_page",
  "create_product",
  "create_reservation",
  "create_stocktake",
  "create_supplier",
  "create_variant",
  "deactivate_bundle",
  "delete_banner",
  "delete_brand",
  "delete_category",
  "delete_comment",
  "delete_coupon",
  "delete_goods_receipt",
  "delete_goods_receipt_line",
  "delete_page",
  "delete_product",
  "delete_stocktake",
  "delete_stocktake_line",
  "delete_supplier",
  "duplicate_product",
  "fulfil_reservation",
  "moderate_comment",
  "payment_recorded",
  "post_goods_receipt",
  "post_pending_counter_sale",
  "post_stocktake",
  "record_reservation_payment",
  "release_reservation",
  "reorder_brands",
  "resolve_stocktake_conflict",
  "reverse_goods_receipt",
  "send_notification",
  "set_delivery_fee",
  "set_stocktake_opening_costs",
  "update_banner",
  "update_brand",
  "update_bundle",
  "update_category",
  "update_coupon",
  "update_goods_receipt",
  "update_goods_receipt_line",
  "update_notification_preferences",
  "update_order_notes",
  "update_order_status",
  "update_page",
  "update_product",
  "update_product_price",
  "update_reservation_price",
  "update_settings",
  "update_stocktake",
  "update_stocktake_line",
  "update_supplier",
  "update_variant",
  "upsert_page_translation",
  "void_counter_sale",
];

export const ACTION_LABEL_KEYS: Record<string, MessageKey> = {
  add_goods_receipt_line: "Admin.Audit.actions.add_goods_receipt_line",
  add_stocktake_line: "Admin.Audit.actions.add_stocktake_line",
  adjust_stock: "Admin.Audit.actions.adjust_stock",
  adjust_stock_movement: "Admin.Audit.actions.adjust_stock_movement",
  auth_denied: "Admin.Audit.actions.auth_denied",
  bulk_delete_products: "Admin.Audit.actions.bulk_delete_products",
  bulk_flag_products: "Admin.Audit.actions.bulk_flag_products",
  cancel_restock: "Admin.Audit.actions.cancel_restock",
  change_user_role: "Admin.Audit.actions.change_user_role",
  create_banner: "Admin.Audit.actions.create_banner",
  create_brand: "Admin.Audit.actions.create_brand",
  create_bundle: "Admin.Audit.actions.create_bundle",
  create_category: "Admin.Audit.actions.create_category",
  create_coupon: "Admin.Audit.actions.create_coupon",
  create_goods_receipt: "Admin.Audit.actions.create_goods_receipt",
  create_page: "Admin.Audit.actions.create_page",
  create_product: "Admin.Audit.actions.create_product",
  create_reservation: "Admin.Audit.actions.create_reservation",
  create_stocktake: "Admin.Audit.actions.create_stocktake",
  create_supplier: "Admin.Audit.actions.create_supplier",
  create_variant: "Admin.Audit.actions.create_variant",
  deactivate_bundle: "Admin.Audit.actions.deactivate_bundle",
  delete_banner: "Admin.Audit.actions.delete_banner",
  delete_brand: "Admin.Audit.actions.delete_brand",
  delete_category: "Admin.Audit.actions.delete_category",
  delete_comment: "Admin.Audit.actions.delete_comment",
  delete_coupon: "Admin.Audit.actions.delete_coupon",
  delete_goods_receipt: "Admin.Audit.actions.delete_goods_receipt",
  delete_goods_receipt_line: "Admin.Audit.actions.delete_goods_receipt_line",
  delete_page: "Admin.Audit.actions.delete_page",
  delete_product: "Admin.Audit.actions.delete_product",
  delete_stocktake: "Admin.Audit.actions.delete_stocktake",
  delete_stocktake_line: "Admin.Audit.actions.delete_stocktake_line",
  delete_supplier: "Admin.Audit.actions.delete_supplier",
  duplicate_product: "Admin.Audit.actions.duplicate_product",
  fulfil_reservation: "Admin.Audit.actions.fulfil_reservation",
  moderate_comment: "Admin.Audit.actions.moderate_comment",
  payment_recorded: "Admin.Audit.actions.payment_recorded",
  post_goods_receipt: "Admin.Audit.actions.post_goods_receipt",
  post_pending_counter_sale: "Admin.Audit.actions.post_pending_counter_sale",
  post_stocktake: "Admin.Audit.actions.post_stocktake",
  record_reservation_payment: "Admin.Audit.actions.record_reservation_payment",
  release_reservation: "Admin.Audit.actions.release_reservation",
  reorder_brands: "Admin.Audit.actions.reorder_brands",
  resolve_stocktake_conflict: "Admin.Audit.actions.resolve_stocktake_conflict",
  reverse_goods_receipt: "Admin.Audit.actions.reverse_goods_receipt",
  send_notification: "Admin.Audit.actions.send_notification",
  set_delivery_fee: "Admin.Audit.actions.set_delivery_fee",
  set_stocktake_opening_costs: "Admin.Audit.actions.set_stocktake_opening_costs",
  update_banner: "Admin.Audit.actions.update_banner",
  update_brand: "Admin.Audit.actions.update_brand",
  update_bundle: "Admin.Audit.actions.update_bundle",
  update_category: "Admin.Audit.actions.update_category",
  update_coupon: "Admin.Audit.actions.update_coupon",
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
