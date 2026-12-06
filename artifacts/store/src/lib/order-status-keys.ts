// Locale key for every order status; unknown statuses fall back to the raw value at the call site.
export const ORDER_STATUS_KEYS: Record<string, string> = {
  pending: "Admin.Orders.statusPending",
  phone_verified: "Admin.Orders.statusPhoneVerified",
  courier_assigned: "Admin.Orders.statusCourierAssigned",
  shipped: "Admin.Orders.statusShipped",
  delivered: "Admin.Orders.statusDelivered",
  refused_at_delivery: "Admin.Orders.statusRefusedAtDelivery",
  cancelled: "Admin.Orders.statusCancelled",
};
