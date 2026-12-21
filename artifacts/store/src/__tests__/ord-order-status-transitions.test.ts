import { describe, it, expect } from "vitest";
import {
  ORDER_STATUSES as STORE_ORDER_STATUSES,
  ORDER_STATUS_TRANSITIONS as STORE_TRANSITIONS,
  getAllowedNextStatuses as storeAllowedNext,
  isOrderStatusTransitionAllowed as storeTransitionAllowed,
} from "@/lib/order-status";

describe("ORD-003: Store order status transition map", () => {
  it("matches canonical statuses and transitions", () => {
    expect(STORE_ORDER_STATUSES).toEqual([
      "pending",
      "phone_verified",
      "preparing",
      "ready_for_dispatch",
      "shipped",
      "delivery_failed",
      "delivered",
      "refused_at_delivery",
      "cancelled",
    ]);
    expect(STORE_TRANSITIONS).toEqual({
      pending: ["phone_verified", "cancelled"],
      phone_verified: ["preparing", "ready_for_dispatch", "cancelled"],
      preparing: ["ready_for_dispatch", "cancelled"],
      ready_for_dispatch: ["shipped", "delivered", "cancelled"],
      shipped: ["delivered", "refused_at_delivery", "delivery_failed", "cancelled"],
      delivery_failed: ["ready_for_dispatch", "cancelled"],
      delivered: [],
      refused_at_delivery: [],
      cancelled: [],
    });
  });

  it("enforces allowed linear transitions and pre-shipment cancellation", () => {
    expect(storeAllowedNext("pending")).toEqual(["phone_verified", "cancelled"]);
    expect(storeAllowedNext("cancelled")).toEqual([]);
    expect(storeTransitionAllowed("shipped", "refused_at_delivery")).toBe(true);
    expect(storeTransitionAllowed("cancelled", "pending")).toBe(false);
  });

  it("#493: the order's kind and the store's preparing step shape the next statuses", () => {
    expect(storeAllowedNext("phone_verified")).toEqual(["ready_for_dispatch", "cancelled"]);
    expect(storeAllowedNext("phone_verified", { preparingEnabled: true })).toEqual(["preparing", "ready_for_dispatch", "cancelled"]);
    expect(storeAllowedNext("ready_for_dispatch", { isPickup: true })).toEqual(["delivered", "cancelled"]);
    expect(storeAllowedNext("ready_for_dispatch")).toEqual(["shipped", "cancelled"]);
    expect(storeTransitionAllowed("ready_for_dispatch", "shipped", { isPickup: true })).toBe(false);
    expect(storeTransitionAllowed("shipped", "delivery_failed", { isPickup: true })).toBe(false);
    expect(storeTransitionAllowed("delivery_failed", "ready_for_dispatch")).toBe(true);
  });
});
