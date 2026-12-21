import { describe, it, expect } from "vitest";
import { getEffectiveLimit, claimQuota, startNewWindow, queryQuotaUsage } from "../../src/lib/store-hooks/quota";

describe("store-quota normalization & startNewWindow edge cases", () => {
  it("clamps negative, NaN, and fractional inputs safely", () => {
    expect(getEffectiveLimit({ products: 10.9 }, "products")).toBe(10);
    expect(getEffectiveLimit({ products: -5 }, "products")).toBe(0);
    expect(getEffectiveLimit({ products: NaN }, "products")).toBe(0);

    expect(claimQuota({ currentUsage: 4.9, limit: 10, requested: 1 })).toEqual({ allowed: true, newUsage: 5 });
    expect(claimQuota({ currentUsage: 5, limit: 10, requested: 0.3 })).toEqual({ allowed: true, newUsage: 6 });
    expect(claimQuota({ currentUsage: -5, limit: 10, requested: 1 })).toEqual({ allowed: true, newUsage: 1 });

    const rejected = claimQuota({ currentUsage: 50, limit: 50, requested: 1 });
    expect(rejected.allowed).toBe(false);
    if (!rejected.allowed) expect(rejected.error.length).toBeGreaterThan(0);

    expect(queryQuotaUsage(-3, -5)).toEqual({ limit: 0, usage: 0 });
    expect(queryQuotaUsage(5.7, 10.9)).toEqual({ limit: 10, usage: 5 });
  });

  it("startNewWindow resets usage to 0", () => {
    expect(startNewWindow()).toBe(0);
  });
});
