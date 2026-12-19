// Locale key for every order status; unknown statuses fall back to the raw value at the call site.
export const ORDER_STATUS_KEYS: Record<string, string> = {
  pending: "Admin.Orders.statusPending",
  phone_verified: "Admin.Orders.statusPhoneVerified",
  preparing: "Admin.Orders.statusPreparing",
  ready_for_dispatch: "Admin.Orders.statusReadyForDispatch",
  // Status history written before #493 keeps the old name of ready_for_dispatch.
  courier_assigned: "Admin.Orders.statusReadyForDispatch",
  delivery_failed: "Admin.Orders.statusDeliveryFailed",
  shipped: "Admin.Orders.statusShipped",
  delivered: "Admin.Orders.statusDelivered",
  refused_at_delivery: "Admin.Orders.statusRefusedAtDelivery",
  cancelled: "Admin.Orders.statusCancelled",
};
