import { describe, it, expect } from "vitest";
import { maxBoxes, batchPossible, boughtSeparately, type BoxPart } from "../../src/lib/gift-box-math";
import { calculateDiscount } from "../../src/lib/coupon-calc";

const parts: BoxPart[] = [
  { variant_id: "a", quantity: 1, track_stock: true, price: 8 },
  { variant_id: "b", quantity: 2, track_stock: true, price: 7 },
  { variant_id: "wrap", quantity: 1, track_stock: false, price: 1.5 },
];

describe("gift box numbers", () => {
  it("counts the boxes the scarcest stocked part allows and ignores services", () => {
    expect(maxBoxes(parts, new Map([["a", 10], ["b", 9]]))).toBe(4);
    expect(maxBoxes(parts, new Map([["a", 0], ["b", 9]]))).toBe(0);
    expect(maxBoxes(parts, new Map([["a", -3], ["b", 9]]))).toBe(0);
  });
  it("has no limit when no part is stocked", () => {
    expect(maxBoxes([{ variant_id: "s", quantity: 1, track_stock: false, price: 2 }], new Map())).toBeNull();
  });
  it("counts what a batch can still make from its holds", () => {
    expect(batchPossible(parts, new Map([["a", 3], ["b", 6]]))).toBe(3);
    expect(batchPossible(parts, new Map([["a", 3], ["b", 5]]))).toBe(2);
    expect(batchPossible(parts, new Map())).toBe(0);
  });
  it("prices the parts bought one by one in whole qəpik and never shows a negative saving", () => {
    expect(boughtSeparately(parts, 20)).toEqual({ total: 23.5, saving: 3.5 });
    expect(boughtSeparately(parts, 30)).toEqual({ total: 23.5, saving: 0 });
    expect(boughtSeparately([{ variant_id: "x", quantity: 3, track_stock: true, price: 0.1 }], 0.2)).toEqual({ total: 0.3, saving: 0.1 });
  });
});

describe("coupons leave gift box lines out", () => {
  const pct = { discount_type: "percentage" as const, discount_value: 10, min_order_amount: null };
  const fixed = { discount_type: "fixed" as const, discount_value: 15, min_order_amount: 50 };
  it("takes a percentage of the lines that are not boxes", () => {
    expect(calculateDiscount(pct, 100, 60)).toEqual({ ok: true, discount_amount: 6 });
    expect(calculateDiscount(pct, 100)).toEqual({ ok: true, discount_amount: 10 });
  });
  it("caps a fixed coupon at the lines that are not boxes", () => {
    expect(calculateDiscount(fixed, 100, 10)).toEqual({ ok: true, discount_amount: 10 });
    expect(calculateDiscount(fixed, 100, 0)).toEqual({ ok: true, discount_amount: 0 });
  });
  it("still checks the minimum order against the whole cart", () => {
    expect(calculateDiscount(fixed, 60, 5)).toEqual({ ok: true, discount_amount: 5 });
    expect(calculateDiscount(fixed, 40, 40).ok).toBe(false);
  });
});
