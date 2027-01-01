import { RESTOCK_STATUSES } from "@/lib/order-status";

/**
 * What a status change does to the order's stock (S4, docs/rules/03-stock.md §3 Q2 and Q6), as a message key.
 * Orders placed before S4 (stock_taken_at_placement) restock at a cancel or a refusal as before. Later orders
 * release their holds at an early cancel; after a courier is assigned their units stay with the courier.
 */
export function orderStockNoticeKey(
  order: { status: string; stock_taken_at_placement?: boolean | null; is_pickup?: boolean | null },
  newStatus: string,
): string | null {
  // #775: a pickup order is handed over only with its payment (cash or card, ST147); say so, never the courier text.
  if (order.is_pickup === true && newStatus === "delivered" && newStatus !== order.status) {
    return "Admin.OrderDesk.err_pickup_payment_required";
  }
  if (newStatus === order.status || !(RESTOCK_STATUSES as readonly string[]).includes(newStatus)) return null;
  if (order.stock_taken_at_placement === true) return "Admin.OrderDetail.cancelWarning";
  if (order.status === "pending" || order.status === "phone_verified" || order.status === "preparing") {
    return "Admin.OrderDetail.cancelReleaseWarning";
  }
  return "Admin.OrderDetail.courierUnitsWarning";
}
