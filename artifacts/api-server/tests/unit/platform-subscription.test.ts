import { describe, it, expect } from "vitest";
import {
  filterBySubscriptionStatus,
  validateSubscriptionStatusUpdate,
  VALID_SUBSCRIPTION_STATUSES,
} from "../../src/lib/platform/subscription";

function makeStore(id: string, subscriptionStatus: string) {
  return {
    id,
    name: `Store ${id}`,
    platform_status: "active",
    subscription_status: subscriptionStatus,
    subscription_plan_id: "plan-1",
  };
}

describe("filterBySubscriptionStatus", () => {
  it("filters by exact case-sensitive match and preserves extra fields", () => {
    const stores: Array<ReturnType<typeof makeStore> & { extra_field?: string }> = [
      { ...makeStore("s1", "active"), extra_field: "kept" },
      makeStore("s2", "trialing"),
      makeStore("s3", "past_due"),
      makeStore("s4", "cancelled"),
      makeStore("s5", "Past_Due"),
    ];
    expect(filterBySubscriptionStatus(stores, "active").map((s) => s.id)).toEqual(["s1"]);
    expect(filterBySubscriptionStatus(stores, "active")[0].extra_field).toBe("kept");
    expect(filterBySubscriptionStatus(stores, "trialing").map((s) => s.id)).toEqual(["s2"]);
    expect(filterBySubscriptionStatus(stores, "past_due").map((s) => s.id)).toEqual(["s3"]);
    expect(filterBySubscriptionStatus(stores, "cancelled").map((s) => s.id)).toEqual(["s4"]);
    expect(filterBySubscriptionStatus(stores, "Active")).toEqual([]);
    expect(filterBySubscriptionStatus([], "active")).toEqual([]);
  });
});

describe("VALID_SUBSCRIPTION_STATUSES & whitespace rejection", () => {
  it("exposes exact 4 statuses and rejects whitespace-padded values", () => {
    expect(VALID_SUBSCRIPTION_STATUSES).toEqual(["trialing", "active", "past_due", "cancelled"]);
    expect(validateSubscriptionStatusUpdate({ newStatus: " active ", storeExists: true }).valid).toBe(false);
  });
});
