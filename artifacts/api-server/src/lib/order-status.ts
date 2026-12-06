/**
 * Canonical order status state machine shared by the API layer and kept in sync
 * with `public.set_order_status` (supabase/migrations/20261205120000_set_order_status_rpc.sql)
 * and `artifacts/store/src/lib/order-status.ts`.
 */

export const ORDER_STATUSES = [
  "pending",
  "phone_verified",
  "courier_assigned",
  "shipped",
  "delivered",
  "refused_at_delivery",
  "cancelled",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ["phone_verified", "cancelled"],
  phone_verified: ["courier_assigned", "cancelled"],
  courier_assigned: ["shipped", "cancelled"],
  shipped: ["delivered", "refused_at_delivery"],
  delivered: [],
  refused_at_delivery: [],
  cancelled: [],
};

export const DISPATCH_STATUSES: readonly OrderStatus[] = [
  "courier_assigned",
  "shipped",
  "delivered",
];

export const RESTOCK_STATUSES: readonly OrderStatus[] = [
  "cancelled",
  "refused_at_delivery",
];

export function isOrderStatus(value: string): value is OrderStatus {
  return (ORDER_STATUSES as readonly string[]).includes(value);
}

export function getAllowedNextStatuses(current: string): readonly OrderStatus[] {
  if (!isOrderStatus(current)) return [];
  return ORDER_STATUS_TRANSITIONS[current];
}

export function isOrderStatusTransitionAllowed(from: string, to: string): boolean {
  if (!isOrderStatus(from) || !isOrderStatus(to)) return false;
  return ORDER_STATUS_TRANSITIONS[from].includes(to);
}
