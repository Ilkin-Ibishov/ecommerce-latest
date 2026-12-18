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
      "courier_assigned",
      "shipped",
      "delivered",
      "refused_at_delivery",
      "cancelled",
    ]);
    expect(STORE_TRANSITIONS).toEqual({
      pending: ["phone_verified", "cancelled"],
      phone_verified: ["courier_assigned", "cancelled"],
      courier_assigned: ["shipped", "cancelled"],
      shipped: ["delivered", "refused_at_delivery"],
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
});
