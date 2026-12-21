import { describe, it, expect } from "vitest";
import { priceCounterSale } from "@workspace/counter-pricing";
import { ApiError } from "@/lib/api-client";
import { draftBody, draftFromDetail, draftReady, emptyDraft, giftBoxError, type GiftBoxDetail } from "@/lib/gift-boxes";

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
