// Unit tests for lib/platform/paid-plans.ts: the paid plan each store has now, read by the platform store list,
// store page and analytics from store_plan_invoices (issue #378).
import { describe, it, expect } from "vitest";
import { monthlyAmount, paidPlansByStore, type PaidInvoiceRow } from "../../src/lib/platform/paid-plans";

const NOW = new Date("2026-12-14T12:00:00Z");

function row(overrides: Partial<PaidInvoiceRow> = {}): PaidInvoiceRow {
  return {
    store_id: "s1",
    plan: "business",
    billing_interval: "monthly",
    amount: 49,
    status: "paid",
    period_start: "2026-12-01T00:00:00Z",
    period_end: "2027-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("monthlyAmount", () => {
  it("keeps a monthly invoice as it is", () => {
    expect(monthlyAmount({ amount: 49, billing_interval: "monthly" })).toBe(49);
  });

  it("spreads a yearly invoice over its 12 months (a year costs 10 months' price)", () => {
    expect(monthlyAmount({ amount: "990.00", billing_interval: "yearly" })).toBeCloseTo(82.5, 10);
  });

  it("reads a bad amount as 0", () => {
    expect(monthlyAmount({ amount: "abc", billing_interval: "monthly" })).toBe(0);
    expect(monthlyAmount({ amount: -5, billing_interval: "monthly" })).toBe(0);
  });
});

describe("paidPlansByStore", () => {
  it("returns the paid plan whose period covers now, with its monthly amount", () => {
    const map = paidPlansByStore([row()], NOW);
    expect(map.get("s1")).toEqual({ plan: "business", monthly: 49 });
  });

  it("leaves out invoices that are not paid", () => {
    for (const status of ["open", "claimed", "void", "rejected"]) {
      expect(paidPlansByStore([row({ status })], NOW).size).toBe(0);
    }
  });

  it("leaves out a paid period that has ended or not started yet", () => {
    const ended = row({ period_start: "2026-11-01T00:00:00Z", period_end: "2026-12-01T00:00:00Z" });
    const future = row({ period_start: "2027-01-01T00:00:00Z", period_end: "2027-02-01T00:00:00Z" });
    expect(paidPlansByStore([ended, future], NOW).size).toBe(0);
  });

  it("treats the period end as exclusive", () => {
    const endsNow = row({ period_end: NOW.toISOString() });
    expect(paidPlansByStore([endsNow], NOW).size).toBe(0);
  });

  it("picks the highest plan when two paid periods cover now", () => {
    const start = row({ plan: "start", amount: 19 });
    const pro = row({ plan: "pro", amount: 990, billing_interval: "yearly" });
    const map = paidPlansByStore([pro, start], NOW);
    expect(map.get("s1")?.plan).toBe("pro");
    expect(map.get("s1")?.monthly).toBeCloseTo(82.5, 10);
    expect(paidPlansByStore([start, pro], NOW).get("s1")?.plan).toBe("pro");
  });

  it("ignores a plan id the catalog does not know", () => {
    expect(paidPlansByStore([row({ plan: "enterprise" })], NOW).size).toBe(0);
  });

  it("keeps each store separate", () => {
    const map = paidPlansByStore([row({ store_id: "a", plan: "start", amount: 19 }), row({ store_id: "b", plan: "pro", amount: 99 })], NOW);
    expect(map.get("a")).toEqual({ plan: "start", monthly: 19 });
    expect(map.get("b")).toEqual({ plan: "pro", monthly: 99 });
  });
});
