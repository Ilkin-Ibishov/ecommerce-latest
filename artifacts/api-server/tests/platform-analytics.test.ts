// Feature: super-admin-platform — unit tests for lib/platform/analytics.ts
// Requirements: 19.1, 19.2, 19.3, 19.8, 19.9

import { describe, it, expect } from "vitest";
import {
  computeAnalytics,
  type StoreRecord,
  type StatusTransitionRecord,
} from "../src/lib/platform/analytics";
import type { PaidPlan } from "../src/lib/platform/paid-plans";

describe("computeAnalytics", () => {
  const periodFrom = "2024-01-01";
  const periodTo = "2024-01-31";

  // Paid plans in force now, as loadPaidPlans reads them from store_plan_invoices (issue #378).
  const proMonthly: PaidPlan = { plan: "pro", monthly: 99 };
  const businessYearly: PaidPlan = { plan: "business", monthly: 490 / 12 };

  describe("empty input returns all zeros (R19.9)", () => {
    it("returns zeros when no stores and no transitions", () => {
      const result = computeAnalytics({
        stores: [],
        transitions: [],
        periodFrom,
        periodTo,
      });

      expect(result).toEqual({
        mrr: "0.00",
        active_count: 0,
        past_due_count: 0,
        cancelled_count: 0,
        new_stores: 0,
        churned_stores: 0,
        revenue_by_plan: [],
      });
    });
  });

  describe("status counts (R19.1)", () => {
    it("counts active, past_due, and cancelled stores correctly", () => {
      const stores: StoreRecord[] = [
        { id: "s1", subscription_status: "active", paid: proMonthly, created_at: "2023-06-01T00:00:00Z" },
        { id: "s2", subscription_status: "active", paid: proMonthly, created_at: "2023-07-01T00:00:00Z" },
        { id: "s3", subscription_status: "past_due", paid: proMonthly, created_at: "2023-08-01T00:00:00Z" },
        { id: "s4", subscription_status: "cancelled", paid: null, created_at: "2023-09-01T00:00:00Z" },
        { id: "s5", subscription_status: "trialing", paid: null, created_at: "2023-10-01T00:00:00Z" },
      ];

      const result = computeAnalytics({
        stores,
        transitions: [],
        periodFrom,
        periodTo,
      });

      expect(result.active_count).toBe(2);
      expect(result.past_due_count).toBe(1);
      expect(result.cancelled_count).toBe(1);
    });
  });

  describe("MRR calculation (R19.1)", () => {
    it("sums what each store pays per month for its paid plan, whatever the registry status", () => {
      const stores: StoreRecord[] = [
        { id: "s1", subscription_status: "active", paid: proMonthly, created_at: "2023-01-01T00:00:00Z" },
        { id: "s2", subscription_status: "active", paid: businessYearly, created_at: "2023-01-01T00:00:00Z" },
        { id: "s3", subscription_status: "past_due", paid: proMonthly, created_at: "2023-01-01T00:00:00Z" },
      ];

      const result = computeAnalytics({
        stores,
        transitions: [],
        periodFrom,
        periodTo,
      });

      // MRR = 99 + 490/12 + 99 (past_due in the registry still pays: v1 billing does not keep that status in step)
      expect(result.mrr).toBe("238.83");
    });

    it("returns 0.00 MRR when no store has a paid plan in force", () => {
      const stores: StoreRecord[] = [
        { id: "s1", subscription_status: "past_due", paid: null, created_at: "2023-01-01T00:00:00Z" },
      ];

      const result = computeAnalytics({
        stores,
        transitions: [],
        periodFrom,
        periodTo,
      });

      expect(result.mrr).toBe("0.00");
    });

    it("ignores active stores with nothing paid for now", () => {
      const stores: StoreRecord[] = [
        { id: "s1", subscription_status: "active", paid: null, created_at: "2023-01-01T00:00:00Z" },
      ];

      const result = computeAnalytics({
        stores,
        transitions: [],
        periodFrom,
        periodTo,
      });

      expect(result.mrr).toBe("0.00");
    });

    it("formats MRR to exactly 2 decimal places", () => {
      // yearly invoice: 1000 / 12 = 83.333...
      const stores: StoreRecord[] = [
        { id: "s1", subscription_status: "active", paid: { plan: "pro", monthly: 1000 / 12 }, created_at: "2023-01-01T00:00:00Z" },
      ];

      const result = computeAnalytics({
        stores,
        transitions: [],
        periodFrom,
        periodTo,
      });

      expect(result.mrr).toBe("83.33");
    });
  });

  describe("new stores within period (R19.2)", () => {
    it("counts stores created within the inclusive period", () => {
      const stores: StoreRecord[] = [
        { id: "s1", subscription_status: "active", paid: null, created_at: "2024-01-01T00:00:00Z" }, // on start boundary
        { id: "s2", subscription_status: "active", paid: null, created_at: "2024-01-15T12:00:00Z" }, // in the middle
        { id: "s3", subscription_status: "active", paid: null, created_at: "2024-01-31T23:59:59Z" }, // on end boundary
        { id: "s4", subscription_status: "active", paid: null, created_at: "2023-12-31T23:59:59Z" }, // before period
        { id: "s5", subscription_status: "active", paid: null, created_at: "2024-02-01T00:00:00Z" }, // after period
      ];

      const result = computeAnalytics({
        stores,
        transitions: [],
        periodFrom,
        periodTo,
      });

      expect(result.new_stores).toBe(3);
    });
  });

  describe("churned stores within period (R19.2)", () => {
    it("counts transitions to cancelled within the inclusive period", () => {
      const transitions: StatusTransitionRecord[] = [
        { store_id: "s1", new_status: "cancelled", timestamp: "2024-01-15T10:00:00Z" },
        { store_id: "s2", new_status: "cancelled", timestamp: "2024-01-01T00:00:00Z" }, // boundary start
        { store_id: "s3", new_status: "cancelled", timestamp: "2024-01-31T23:59:59Z" }, // boundary end
        { store_id: "s4", new_status: "cancelled", timestamp: "2023-12-31T23:59:59Z" }, // before
        { store_id: "s5", new_status: "active", timestamp: "2024-01-20T00:00:00Z" }, // different status
      ];

      const result = computeAnalytics({
        stores: [],
        transitions,
        periodFrom,
        periodTo,
      });

      expect(result.churned_stores).toBe(3);
    });
  });

  describe("revenue by plan (R19.3)", () => {
    it("groups revenue by plan, in catalog order", () => {
      const stores: StoreRecord[] = [
        { id: "s1", subscription_status: "active", paid: proMonthly, created_at: "2023-01-01T00:00:00Z" },
        { id: "s2", subscription_status: "active", paid: proMonthly, created_at: "2023-01-01T00:00:00Z" },
        { id: "s3", subscription_status: "active", paid: businessYearly, created_at: "2023-01-01T00:00:00Z" },
        { id: "s4", subscription_status: "past_due", paid: proMonthly, created_at: "2023-01-01T00:00:00Z" },
      ];

      const result = computeAnalytics({
        stores,
        transitions: [],
        periodFrom,
        periodTo,
      });

      // Pro: 99 * 3 = 297.00 (s4 is past_due in the registry but has paid); Biznes yearly: 490/12 = 40.83
      expect(result.revenue_by_plan).toEqual([
        { plan_id: "business", plan_name: "business", revenue: "40.83" },
        { plan_id: "pro", plan_name: "pro", revenue: "297.00" },
      ]);
    });

    it("revenue_by_plan sums consistently with MRR", () => {
      const stores: StoreRecord[] = [
        { id: "s1", subscription_status: "active", paid: proMonthly, created_at: "2023-01-01T00:00:00Z" },
        { id: "s2", subscription_status: "active", paid: businessYearly, created_at: "2023-01-01T00:00:00Z" },
      ];

      const result = computeAnalytics({
        stores,
        transitions: [],
        periodFrom,
        periodTo,
      });

      const totalRevenue = result.revenue_by_plan.reduce(
        (sum, r) => sum + parseFloat(r.revenue),
        0,
      );

      expect(parseFloat(result.mrr)).toBeCloseTo(totalRevenue, 2);
    });

    it("returns empty revenue_by_plan when no store has a paid plan in force", () => {
      const stores: StoreRecord[] = [
        { id: "s1", subscription_status: "cancelled", paid: null, created_at: "2023-01-01T00:00:00Z" },
      ];

      const result = computeAnalytics({
        stores,
        transitions: [],
        periodFrom,
        periodTo,
      });

      expect(result.revenue_by_plan).toEqual([]);
    });
  });

  describe("consistency with Control_Plane records only (R19.8)", () => {
    it("counts an active store with no paid plan as active, with no MRR contribution", () => {
      const stores: StoreRecord[] = [
        { id: "s1", subscription_status: "active", paid: null, created_at: "2023-01-01T00:00:00Z" },
      ];

      const result = computeAnalytics({
        stores,
        transitions: [],
        periodFrom,
        periodTo,
      });

      // Still counted as active, but no MRR contribution
      expect(result.active_count).toBe(1);
      expect(result.mrr).toBe("0.00");
      expect(result.revenue_by_plan).toEqual([]);
    });
  });
});
