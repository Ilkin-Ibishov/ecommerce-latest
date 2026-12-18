import { describe, it, expect } from "vitest";
import {
  validatePlanCreate,
  validatePlanEdit,
  getAssignablePlans,
  type PlanRecord,
  type PlanCreateInput,
} from "../../src/lib/platform/plans";

function makePlan(overrides: Partial<PlanRecord> = {}): PlanRecord {
  return {
    id: "plan-1",
    name: "Basic Plan",
    name_normalized: "basic plan",
    price: 29.99,
    billing_interval: "monthly",
    feature_flags: {},
    quota_limits: {},
    archived: false,
    ...overrides,
  };
}

function makeInput(overrides: Partial<PlanCreateInput> = {}): PlanCreateInput {
  return { name: "New Plan", price: 49.99, billing_interval: "monthly", ...overrides };
}

describe("validatePlanCreate boundaries & multi-error", () => {
  it("accepts 120-char name, 0 price, and max boundary price; collects all errors on invalid input", () => {
    expect(validatePlanCreate(makeInput({ name: "a".repeat(120) }), [])).toEqual({ valid: true });
    expect(validatePlanCreate(makeInput({ price: 0 }), [])).toEqual({ valid: true });
    expect(validatePlanCreate(makeInput({ price: 999999999.99 }), [])).toEqual({ valid: true });

    const multi = validatePlanCreate(makeInput({ name: "", price: -5, billing_interval: "bad" }), []);
    expect(multi.valid).toBe(false);
    if (!multi.valid) {
      expect(multi.httpStatus).toBe(400);
      expect(multi.errors).toHaveLength(3);
    }
  });
});

describe("validatePlanEdit", () => {
  const currentPlan = makePlan({ id: "plan-current" });

  it("validates partial fields only when provided", () => {
    expect(validatePlanEdit({ price: 59.99 }, currentPlan, [currentPlan])).toEqual({ valid: true });
    expect(validatePlanEdit({}, currentPlan, [currentPlan])).toEqual({ valid: true });
    expect(validatePlanEdit({ name: "" }, currentPlan, [currentPlan])).toMatchObject({ valid: false, httpStatus: 400 });
    expect(validatePlanEdit({ price: -1 }, currentPlan, [currentPlan])).toMatchObject({ valid: false, httpStatus: 400 });
    expect(validatePlanEdit({ billing_interval: "weekly" }, currentPlan, [currentPlan])).toMatchObject({ valid: false, httpStatus: 400 });
  });

  it("excludes current plan from collision check and returns 409 when colliding with another plan", () => {
    expect(validatePlanEdit({ name: "BASIC PLAN" }, currentPlan, [currentPlan])).toEqual({ valid: true });
    const otherPlan = makePlan({ id: "plan-other", name: "Premium", name_normalized: "premium" });
    expect(validatePlanEdit({ name: "PREMIUM" }, currentPlan, [currentPlan, otherPlan])).toMatchObject({
      valid: false,
      httpStatus: 409,
    });
  });
});

describe("getAssignablePlans", () => {
  it("returns only non-archived plans", () => {
    expect(getAssignablePlans([])).toEqual([]);
    expect(getAssignablePlans([makePlan({ id: "p1", archived: true })])).toEqual([]);
    const mixed = [makePlan({ id: "p1", archived: false }), makePlan({ id: "p2", archived: true }), makePlan({ id: "p3", archived: false })];
    expect(getAssignablePlans(mixed).map((p) => p.id)).toEqual(["p1", "p3"]);
  });
});
