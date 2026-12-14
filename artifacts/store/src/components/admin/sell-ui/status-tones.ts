import type { StatusTone } from "./StatusBadge";

/** Tone of each order status: open work is neutral, the road is warning-free ink, done is green, lost is red. */
export const ORDER_STATUS_TONE: Record<string, StatusTone> = {
  pending: "warning",
  phone_verified: "neutral",
  courier_assigned: "neutral",
  shipped: "neutral",
  delivered: "success",
  refused_at_delivery: "danger",
  cancelled: "info",
};

export function orderStatusTone(status: string): StatusTone {
  return ORDER_STATUS_TONE[status] ?? "info";
}
