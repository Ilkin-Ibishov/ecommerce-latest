import { describe, expect, it } from "vitest";
import { buildPayments, cashToTake, splitRemaining, toCents, usesDebt } from "@/components/admin/counter/payments";
import { overCap, overLimit, parseStoreDebtCap, type TillCustomer } from "@/components/admin/counter/till-customers";
import { counterSaleErrorKey } from "@/components/admin/counter/counterSaleError";

// S6 till payments (spec AC 1-6, 9): the legs the till sends and what stops Complete.
describe("S6 till payments", () => {
  it("reads amounts as qəpik and refuses a third decimal or a sign", () => {
    expect(toCents("12.5")).toBe(1250);
    expect(toCents("12,50")).toBe(1250);
    expect(toCents("")).toBe(0);
    expect(toCents("1.005")).toBeNull();
    expect(toCents("-1")).toBeNull();
  });

  it("sends one leg for a single method", () => {
    expect(buildPayments("card_to_card", 30, {}, false)).toEqual({ legs: [{ method: "card_to_card", amount: 30 }], problem: null });
  });

  it("needs a customer for debt, alone or in a split", () => {
    expect(buildPayments("debt", 30, {}, false).problem).toBe("customer_required");
    expect(buildPayments("debt", 30, {}, true).legs).toEqual([{ method: "debt", amount: 30 }]);
    expect(usesDebt("split", { cash: "10", debt: "20" })).toBe(true);
    expect(usesDebt("split", { cash: "10", card: "20" })).toBe(false);
    expect(buildPayments("split", 30, { cash: "10", debt: "20" }, false).problem).toBe("customer_required");
  });

  it("sends a split only when two or more parts add up exactly to the total", () => {
    expect(buildPayments("split", 0.3, { cash: "0.1", card: "0.2" }, false))
      .toEqual({ legs: [{ method: "cash", amount: 0.1 }, { method: "card", amount: 0.2 }], problem: null });
    expect(buildPayments("split", 30, { cash: "30" }, false).problem).toBe("split_one_leg");
    expect(buildPayments("split", 30, { cash: "10", card: "10" }, false).problem).toBe("split_sum");
    expect(buildPayments("split", 30, { cash: "10.001", card: "20" }, false).problem).toBe("split_bad_amount");
    expect(splitRemaining(30, { cash: "10", card: "5.5" })).toBe(14.5);
    expect(splitRemaining(30, { cash: "40" })).toBe(-10);
  });

  it("counts only the cash part into the drawer", () => {
    expect(cashToTake("cash", 30, {})).toBe(30);
    expect(cashToTake("split", 30, { cash: "12", card: "18" })).toBe(12);
    expect(cashToTake("debt", 30, {})).toBe(0);
  });

  it("warns a seller when the debt would pass the customer's limit", () => {
    const c = { balance: 80, effective_limit: 100 } as TillCustomer;
    expect(overLimit(c, 20)).toBe(false);
    expect(overLimit(c, 20.01)).toBe(true);
  });

  it("maps the S6 refusals to till messages", () => {
    expect(counterSaleErrorKey(409, "ST083")).toBe("Admin.Counter.priceRaiseNotAllowed");
    expect(counterSaleErrorKey(400, "ST084")).toBe("Admin.Counter.invalidPayments");
    expect(counterSaleErrorKey(400, "ST085")).toBe("Admin.Counter.customerRequired");
    expect(counterSaleErrorKey(409, "ST091")).toBe("Admin.Counter.debtTurnedOff");
  });

  it("warns when a debt takes the store's open debt past its cap (audit m5)", () => {
    const cap = { open_debt: 950, cap_enabled: true, cap_amount: 1000 };
    expect(overCap(cap, 50)).toBe(false);
    expect(overCap(cap, 50.01)).toBe(true);
    expect(overCap({ ...cap, cap_enabled: false }, 500)).toBe(false);
    expect(overCap(cap, 0)).toBe(false);
    expect(overCap(null, 500)).toBe(false);
  });

  it("reads the cap as the API sent it and never fills a missing field (#910)", () => {
    expect(parseStoreDebtCap({ open_debt: 950, cap_enabled: true, cap_amount: "1000" }))
      .toEqual({ open_debt: 950, cap_enabled: true, cap_amount: 1000 });
    expect(parseStoreDebtCap({ open_debt: 0, cap_enabled: false, cap_amount: 0 }))
      .toEqual({ open_debt: 0, cap_enabled: false, cap_amount: 0 });
    for (const body of [
      null,
      {},
      { open_debt: 10, cap_amount: 1000 },
      { open_debt: 10, cap_enabled: true },
      { open_debt: 10, cap_enabled: true, cap_amount: null },
      { cap_enabled: true, cap_amount: 1000 },
      { open_debt: "x", cap_enabled: true, cap_amount: 1000 },
      { open_debt: 10, cap_enabled: true, cap_amount: "  " },
      { open_debt: 10, cap_enabled: true, cap_amount: true },
      { open_debt: 10, cap_enabled: "true", cap_amount: 1000 },
    ]) expect(parseStoreDebtCap(body)).toBeNull();
  });
});
