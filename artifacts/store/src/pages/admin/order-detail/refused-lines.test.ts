import { describe, expect, it } from "vitest";
import { deliveredByItem, keptAmount } from "./refused-lines";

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
});
