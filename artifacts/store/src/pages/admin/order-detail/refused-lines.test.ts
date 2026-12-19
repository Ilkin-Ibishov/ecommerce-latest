import { describe, expect, it } from "vitest";
import { actualTotal, deliveredByItem, keptAmount, refusedCents } from "./refused-lines";

describe("refused lines", () => {
  it("reads the delivered units per order line and ignores bad rows", () => {
    expect(deliveredByItem({ lines: [{ order_item_id: "a", delivered: 2 }, { order_item_id: "b", delivered: "x" }, { delivered: 1 }] })).toEqual({ a: 2 });
    expect(deliveredByItem(null)).toEqual({});
  });
  it("prices the kept units from the line total, to the qəpik", () => {
    expect(keptAmount(30, 3, 2)).toBe(20);
    expect(keptAmount(10, 3, 2)).toBe(6.67);
    expect(keptAmount(10, 0, 0)).toBe(10);
  });
  it("takes the refused value like courier_order_due and keeps the rest, so the two never differ by a qəpik", () => {
    expect(refusedCents(10, 3, 2)).toBe(333);
    expect(keptAmount(10, 3, 2)).toBe(6.67);
    // 0.05 for 2 units, 1 refused: refused rounds to 0.03, so kept is 0.02 (rounding the kept half itself would give 0.03)
    expect(refusedCents(0.05, 2, 1)).toBe(3);
    expect(keptAmount(0.05, 2, 1)).toBe(0.02);
    expect(refusedCents(0.07, 2, 1)).toBe(4);
    expect(keptAmount(0.07, 2, 1)).toBe(0.03);
  });
  it("shows the real total as the total less every refused value", () => {
    const items = [{ id: "a", line_total: 10, quantity: 3 }, { id: "b", line_total: 0.07, quantity: 2 }];
    expect(actualTotal(20.07, items, { a: 2, b: 1 })).toBe(16.7);
    expect(actualTotal(20.07, items, { a: 3, b: 2 })).toBeNull();
    expect(actualTotal(20.07, items, null)).toBeNull();
  });
});
