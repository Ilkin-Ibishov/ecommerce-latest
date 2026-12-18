import { describe, it, expect } from "vitest";
import { applyBillingEvent, type BillingState } from "../../src/lib/billing/transition";

describe("applyBillingEvent (audit action & manual suspension recovery)", () => {
  it("reactivates manual suspension when subscription is active", () => {
    const manualSuspend: BillingState = {
      subscriptionStatus: "active",
      platformStatus: "suspended",
      gracePeriodActive: false,
    };
    const result = applyBillingEvent(manualSuspend, { type: "payment_recorded", invoiceId: "inv-1" });
    expect(result).not.toBeNull();
    expect(result!.newSubscriptionStatus).toBe("active");
    expect(result!.newPlatformStatus).toBe("active");
    expect(result!.endGracePeriod).toBe(true);
    expect(result!.action).toContain("payment_recorded");
    expect(result!.action).toContain("inv-1");
  });

  it("marks grace-period end on active subscription as no-op", () => {
    const result = applyBillingEvent(
      { subscriptionStatus: "active", platformStatus: "active", gracePeriodActive: false },
      { type: "grace_period_ended", invoiceId: "inv-1" },
    );
    expect(result).toBeNull();
  });
});
