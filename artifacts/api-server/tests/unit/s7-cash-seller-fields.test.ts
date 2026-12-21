import { describe, expect, it } from "vitest";
import type { Request } from "express";
import type { Permission } from "@workspace/common";
import { hideWithout } from "../../src/routes/admin/cash-shared";

// S7 (rules §6) and #538 §9.2: what a hand-over or close answer leaves out for a caller without money.view.
const caller = (userRole: "admin" | "staff" | undefined, keys: Permission[] = []) =>
  ({ userRole, permissions: new Set(keys) }) as unknown as Request;

describe("hideWithout(req, money.view, keys)", () => {
  const handover = { id: "h1", cash_amount: 50, shortfall: 10, debt_paid: 6, extra_amount: 9, courier_balance: 0 };
  const debtKeys = ["courier_balance", "debt_paid", "extra_amount"];

  it("drops a courier's debt from a seller's hand-over answer", () => {
    expect(hideWithout(caller("staff", ["counter.manage"]), "money.view", debtKeys)(handover))
      .toEqual({ id: "h1", cash_amount: 50, shortfall: 10 });
  });

  it("keeps everything for the owner", () => {
    expect(hideWithout(caller("admin"), "money.view", debtKeys)(handover)).toEqual(handover);
  });

  it("keeps everything for an employee who holds money.view", () => {
    expect(hideWithout(caller("staff", ["counter.manage", "money.view"]), "money.view", debtKeys)(handover)).toEqual(handover);
  });

  it("drops the running totals and the period from a seller's close", () => {
    const close = { id: "c1", difference: -10, totals: { sales_cash: 100 }, period: { sales_cash: 40 } };
    expect(hideWithout(caller("staff"), "money.view", ["totals", "period"])(close)).toEqual({ id: "c1", difference: -10 });
  });

  it("treats a caller without a role or keys as lacking the permission", () => {
    expect(hideWithout(caller(undefined), "money.view", ["debt_paid"])({ debt_paid: 1, id: "x" })).toEqual({ id: "x" });
  });
});
