import { describe, expect, it } from "vitest";
import { isAboveSalePrice, receiptTotals } from "@/lib/receipt-review";

describe("a cost above the sale price", () => {
  it.each([
    [1550, 42, true], [42.01, 42, true], [42, 42, false], [15.5, 42, false],
    [0.1 + 0.2, 0.3, false], // the same qəpik, whatever the float says
    [5, 0, false], [5, null, false], [5, undefined, false], [null, 42, false], [undefined, 42, false], [NaN, 42, false],
  ])("cost %s, sale price %s: %s", (cost, price, above) => expect(isAboveSalePrice(cost, price)).toBe(above));
});

describe("what a receipt adds up to", () => {
  it("counts lines, units and money, extra costs included", () => {
    expect(receiptTotals([
      { quantity: 2, unit_cost: 15.5, total_cost: 31 }, { quantity: 1, unit_of_measure: "pcs", unit_cost: 44.5 },
    ], 10)).toEqual({ lines: 2, quantity: 3, unit: "pcs", goods: 75.5, extra: 10, total: 85.5 });
  });
  it("names no unit when the lines differ, and shows no float noise", () => {
    expect(receiptTotals([{ quantity: 0.1, unit_of_measure: "kg" }, { quantity: 0.2 }])).toMatchObject({ quantity: 0.3, unit: null });
  });
  it("a line without a cost adds nothing; no extra cost is 0", () => {
    expect(receiptTotals([{ quantity: 2, unit_cost: null }], null)).toMatchObject({ goods: 0, extra: 0, total: 0 });
  });
});
