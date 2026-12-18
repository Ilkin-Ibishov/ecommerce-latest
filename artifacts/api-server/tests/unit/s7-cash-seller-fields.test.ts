import { describe, expect, it } from "vitest";
import { hideFromSeller } from "../../src/routes/admin/cash-shared";

// S7 (rules §6): what a seller's hand-over and close answers leave out. The routes pass req.userRole.
describe("hideFromSeller", () => {
  const handover = { id: "h1", cash_amount: 50, shortfall: 10, debt_paid: 6, extra_amount: 9, courier_balance: 0 };
  const shape = hideFromSeller;

  it("drops a courier's debt from a seller's hand-over answer", () => {
    expect(shape("staff", ["courier_balance", "debt_paid", "extra_amount"])(handover))
      .toEqual({ id: "h1", cash_amount: 50, shortfall: 10 });
  });

  it("keeps everything for the owner", () => {
    expect(shape("admin", ["courier_balance", "debt_paid", "extra_amount"])(handover)).toEqual(handover);
  });

  it("drops the running totals and the period from a seller's close", () => {
    const close = { id: "c1", difference: -10, totals: { sales_cash: 100 }, period: { sales_cash: 40 } };
    expect(shape("staff", ["totals", "period"])(close)).toEqual({ id: "c1", difference: -10 });
  });

  it("treats a missing role as a seller", () => {
    expect(shape(undefined, ["debt_paid"])({ debt_paid: 1, id: "x" })).toEqual({ id: "x" });
  });
});
