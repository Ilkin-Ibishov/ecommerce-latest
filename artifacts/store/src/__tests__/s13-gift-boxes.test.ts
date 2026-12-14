import { describe, it, expect } from "vitest";
import { maxBoxes, batchPossible, boughtSeparately, type BoxPart } from "../../../api-server/src/lib/gift-box-math";
import { calculateDiscount } from "../../../api-server/src/lib/coupon-calc";
import { priceCounterSale } from "@workspace/counter-pricing";
import { ApiError } from "@/lib/api-client";
import { draftBody, draftFromDetail, draftReady, emptyDraft, giftBoxError, type GiftBoxDetail } from "@/lib/gift-boxes";

// S13 gift boxes: the pure numbers the box screens show, the coupon rule that leaves box lines out, and
// the form helpers of the gift box pages.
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

describe("gift box form helpers", () => {
  const two = [
    { variant_id: "a", label: "A", quantity: 1, returnable: true },
    { variant_id: "b", label: "B", quantity: 2, returnable: false },
  ];
  it("needs a name, a price above 0 and 2 to 20 parts", () => {
    expect(draftReady({ ...emptyDraft, name: "Box", price: "20", parts: two })).toBe(true);
    expect(draftReady({ ...emptyDraft, name: " ", price: "20", parts: two })).toBe(false);
    expect(draftReady({ ...emptyDraft, name: "Box", price: "0", parts: two })).toBe(false);
    expect(draftReady({ ...emptyDraft, name: "Box", price: "20", parts: two.slice(0, 1) })).toBe(false);
  });
  it("sends empty SKU and barcode as null and keeps each part's count and return rule", () => {
    expect(draftBody({ name: " Box ", price: "20.5", sku: " ", barcode: "", parts: two })).toEqual({
      name: "Box", price: 20.5, sku: null, barcode: null,
      parts: [{ variant_id: "a", quantity: 1, returnable: true }, { variant_id: "b", quantity: 2, returnable: false }],
    });
  });
  it("fills the edit form from a box", () => {
    const box = { name: "Box", price: 20, sku: null, barcode: "123", parts: [
      { line_no: 1, variant_id: "a", title: "Tea", sku: "T1", quantity: 1, returnable: true, price: 8, track_stock: true, available: 3 },
    ] } as unknown as GiftBoxDetail;
    expect(draftFromDetail(box)).toEqual({
      name: "Box", price: "20", sku: "", barcode: "123",
      parts: [{ variant_id: "a", label: "Tea (T1)", quantity: 1, returnable: true }],
    });
  });
  it("words the refusals, naming how many boxes the parts make", () => {
    const t = (k: string) => (k === "Admin.GiftBoxes.partsShort" ? "at most {n}" : k);
    expect(giftBoxError(new ApiError("parts_short", 409, { body: { max_boxes: 5 } }), t)).toBe("at most 5");
    expect(giftBoxError(new ApiError("batch_not_open", 409), t)).toBe("Admin.GiftBoxes.err_batch_not_open");
    expect(giftBoxError(new ApiError("Forbidden", 403), t)).toBe("Forbidden");
    expect(giftBoxError(new Error("x"), t)).toBe("Admin.GiftBoxes.failed");
  });
});

describe("the till's sale discount leaves gift box lines out", () => {
  const box = { line_no: 1, variant_id: "box", quantity: 1, charged_unit_price: 65, no_sale_discount: true };
  const mug = { line_no: 2, variant_id: "mug", quantity: 1, charged_unit_price: 29 };
  it("puts the whole discount on the other lines", () => {
    const priced = priceCounterSale([box, mug], [], 1);
    expect(priced.lines.map((l) => l.net_line_total)).toEqual([65, 28]);
    expect(priced.total_amount).toBe(93);
  });
  it("caps the discount at the other lines and gives none on a cart of boxes only", () => {
    expect(priceCounterSale([box, mug], [], 40).owner_discount).toBe(29);
    expect(priceCounterSale([box], [], 5)).toMatchObject({ owner_discount: 0, total_amount: 65 });
  });
});
