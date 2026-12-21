/**
 * Canonical order status state machine shared by the API layer and kept in sync
 * with `public.set_order_status` (supabase/migrations/20261219160100_order_status_v2_set_order_status.sql)
 * and `artifacts/store/src/lib/order-status.ts`.
 *
 * #493 (status model v2): `ready_for_dispatch` (formerly `courier_assigned`) means packed and ready to go out.
 * `preparing` is an optional step the store turns on; `delivery_failed` is an attempt that did not reach the customer.
 * A pickup order goes from `ready_for_dispatch` straight to `delivered` and is never `shipped`.
 */

export const ORDER_STATUSES = [
  "pending",
  "phone_verified",
  "preparing",
  "ready_for_dispatch",
  "shipped",
  "delivery_failed",
  "delivered",
  "refused_at_delivery",
  "cancelled",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Every move the database may allow, before the per-order rules in `orderTransitionContextAllows`. */
export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ["phone_verified", "cancelled"],
  phone_verified: ["preparing", "ready_for_dispatch", "cancelled"],
  preparing: ["ready_for_dispatch", "cancelled"],
  ready_for_dispatch: ["shipped", "delivered", "cancelled"],
  shipped: ["delivered", "refused_at_delivery", "delivery_failed", "cancelled"],
  delivery_failed: ["ready_for_dispatch", "cancelled"],
  delivered: [],
  refused_at_delivery: [],
  cancelled: [],
};

/** What the order and its store add to the state machine. Unknown fields read as a delivery order, step off. */
export interface OrderTransitionContext {
  isPickup?: boolean;
  preparingEnabled?: boolean;
}

export const DISPATCH_STATUSES: readonly OrderStatus[] = [
  "ready_for_dispatch",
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

function orderTransitionContextAllows(from: OrderStatus, to: OrderStatus, ctx: OrderTransitionContext): boolean {
  const isPickup = ctx.isPickup === true;
  if (from === "phone_verified" && to === "preparing") return ctx.preparingEnabled === true;
  if (from === "ready_for_dispatch" && to === "shipped") return !isPickup;
  if (from === "ready_for_dispatch" && to === "delivered") return isPickup;
  if (from === "shipped" && to === "delivery_failed") return !isPickup;
  return true;
}

export function getAllowedNextStatuses(current: string, ctx: OrderTransitionContext = {}): readonly OrderStatus[] {
  if (!isOrderStatus(current)) return [];
  return ORDER_STATUS_TRANSITIONS[current].filter((to) => orderTransitionContextAllows(current, to, ctx));
}

export function isOrderStatusTransitionAllowed(from: string, to: string, ctx: OrderTransitionContext = {}): boolean {
  if (!isOrderStatus(from) || !isOrderStatus(to)) return false;
  return ORDER_STATUS_TRANSITIONS[from].includes(to) && orderTransitionContextAllows(from, to, ctx);
}
