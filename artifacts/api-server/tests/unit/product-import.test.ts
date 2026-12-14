import { describe, it, expect } from "vitest";
import {
  categoryCellKey, categoryPath, decideAction, decideVariantAction, validateGroup, normalizeRow, parseNumber, pickSlug, slugify,
  type ExistingProduct,
} from "../../src/services/product-import";

const existing: ExistingProduct = {
  productId: "p1", variantId: "v1", slug: "cay", price: 10, originalPrice: null, brand: null, onHand: 5,
  trackStock: true, cost: 4, isFeatured: false, isOnSale: false, isDealOfDay: false, sortOrder: 0,
  titles: { az: "Çay" }, descriptions: {}, categoryKeys: ["içkilər"], imageUrls: [],
};

describe("slugify and pickSlug", () => {
  it("transliterates Azerbaijani letters", () => {
    expect(slugify("Şəkər Çay & Ördək")).toBe("seker-cay-ordek");
  });
  it("avoids taken slugs, falling back to sku then a counter", () => {
    expect(pickSlug("Çay", "A1", new Set(["cay"]))).toBe("cay-a1");
    expect(pickSlug("Çay", "A1", new Set(["cay", "cay-a1"]))).toBe("cay-2");
  });
});

describe("parseNumber", () => {
  it.each([["12,50", 12.5], ["1 200.5", 1200.5], ["1.200,50", 1200.5], [7, 7], ["3", 3]])("%s", (input, out) => {
    expect(parseNumber(input)).toBe(out);
  });
  it("treats blank as undefined and junk as NaN", () => {
    expect(parseNumber("")).toBeUndefined();
    expect(parseNumber("abc")).toBeNaN();
  });
});

describe("normalizeRow", () => {
  it("accepts a full row", () => {
    const { row, errors } = normalizeRow({ sku: " A1 ", name: "Çay", price: "12,5", stock: "3", category: "İçkilər | Qida", track_stock: "bəli" });
    expect(errors).toEqual([]);
    expect(row).toMatchObject({ sku: "A1", name: "Çay", price: 12.5, stock: 3, trackStock: true, categories: ["İçkilər"], extraCategories: ["Qida"] });
  });
  it("reads one category per row: a name or Main > Sub, two levels at most (S12b)", () => {
    expect(normalizeRow({ sku: "A2", category: "Geyim > Köynəklər" }).row?.categories).toEqual(["Geyim > Köynəklər"]);
    expect(normalizeRow({ sku: "A3", category: "A > B > C" }).errors.map((e) => e.code)).toContain("category_invalid");
    expect(categoryCellKey("Geyim > Köynəklər")).toBe("geyim>köynəklər");
    expect(categoryPath(" Geyim ")).toEqual({ main: "Geyim" });
  });
  it("needs a category for a new product, not for an existing one (S12b)", () => {
    const fresh = normalizeRow({ sku: "N2", name: "Yeni", price: 10, cost: 3 }).row!;
    expect(decideAction(fresh, undefined).errors.map((e) => e.code)).toEqual(["category_required"]);
  });
  it("reports every problem in a row", () => {
    const { row, errors } = normalizeRow({ price: "x", stock: "1.5", compare_at_price: 1, image_urls: "ftp://a" });
    expect(row).toBeUndefined();
    expect(errors.map((e) => e.code).sort()).toEqual(["image_urls_invalid", "price_invalid", "sku_required", "stock_invalid"]);
  });
  it("rejects a compare-at price that is not above the price", () => {
    expect(normalizeRow({ sku: "A", price: 10, compare_at_price: 10 }).errors[0].code).toBe("compare_at_price_invalid");
  });
});

describe("decideAction", () => {
  const base = normalizeRow({ sku: "A1", name: "Çay", price: 10, stock: 5, cost: 4, category: "İçkilər" }).row!;
  it("requires name and price to create", () => {
    const r = decideAction({ ...base, name: undefined, price: undefined }, undefined);
    expect(r.errors.map((e) => e.code)).toEqual(["name_required", "price_required"]);
  });
  it("is idempotent: the same data again is unchanged", () => {
    expect(decideAction(base, existing).action).toBe("unchanged");
  });
  it("updates on a price or stock change", () => {
    expect(decideAction({ ...base, price: 11 }, existing).action).toBe("update");
    expect(decideAction({ ...base, stock: 9 }, existing).action).toBe("update");
  });
  it("ignores stock for untracked variants", () => {
    expect(decideAction({ ...base, stock: 9 }, { ...existing, trackStock: false }).action).toBe("unchanged");
  });
});

describe("variants", () => {
  const v = (sku: string, color: string, size?: string) =>
    normalizeRow({ sku, handle: "tee", price: 5, option1_name: "Color", option1_value: color, ...(size ? { option2_name: "Size", option2_value: size } : {}) }).row!;
  it("groups rows with options under a handle", () => {
    expect(v("A", "Red", "M")).toMatchObject({ handle: "tee", options: [{ name: "Color", value: "Red" }, { name: "Size", value: "M" }] });
  });
  it("treats Shopify's Default Title as no option and a handle without options as a simple product", () => {
    const r = normalizeRow({ sku: "A", handle: "tee", option1_name: "Title", option1_value: "Default Title" }).row!;
    expect(r.options).toEqual([]);
    expect(r.handle).toBeUndefined();
  });
  it("rejects options without a handle and half-filled options", () => {
    expect(normalizeRow({ sku: "A", option1_name: "Color", option1_value: "Red" }).errors[0].code).toBe("handle_required");
    expect(normalizeRow({ sku: "A", handle: "t", option1_name: "Color" }).errors[0].code).toBe("option_invalid");
  });
  it("flags mismatching option names and repeated combinations", () => {
    expect([...validateGroup([v("A", "Red", "M"), v("B", "Red", "M")]).keys()]).toEqual([1]);
    expect([...validateGroup([v("A", "Red", "M"), v("B", "Blue")]).keys()]).toEqual([1]);
    expect(validateGroup([v("A", "Red", "M"), v("B", "Red", "L")]).size).toBe(0);
  });
  it("is idempotent for existing variants", () => {
    const ex = { variantId: "x", productId: "p", price: 5, onHand: 2, trackStock: true, cost: 1 };
    const row = { ...v("A", "Red"), stock: 2, cost: 1 };
    expect(decideVariantAction(row, ex).action).toBe("unchanged");
    expect(decideVariantAction({ ...row, stock: 3 }, ex).action).toBe("update");
    expect(decideVariantAction(v("B", "Blue"), undefined).action).toBe("create");
  });
});

describe("opening cost (S3)", () => {
  const row = (extra: Record<string, unknown>) => normalizeRow({ sku: "N1", name: "Yeni", price: 10, category: "Qida", ...extra }).row!;
  const codes = (r: { errors: { code: string }[] }) => r.errors.map((e) => e.code);
  it("refuses a new product or variant without a cost", () => {
    expect(codes(decideAction(row({}), undefined))).toEqual(["cost_required"]);
    expect(codes(decideVariantAction(row({}), undefined))).toEqual(["cost_required"]);
  });
  it("refuses cost 0 on a stock-tracked item without cost_free", () => {
    expect(codes(decideAction(row({ cost: 0 }), undefined))).toEqual(["cost_free_tick_required"]);
    expect(codes(decideAction(row({ cost: 0, cost_free: "bəli" }), undefined))).toEqual([]);
    expect(codes(decideAction(row({ cost: 0, track_stock: "false" }), undefined))).toEqual([]);
  });
  it("accepts a priced new item and does not ask an existing one for a cost", () => {
    expect(codes(decideAction(row({ cost: 3 }), undefined))).toEqual([]);
    expect(codes(decideAction(normalizeRow({ sku: "A1", price: 10 }).row!, existing))).toEqual([]);
  });
  it("rejects a cost_free value that is not true or false", () => {
    expect(normalizeRow({ sku: "A", cost_free: "maybe" }).errors[0].code).toBe("cost_free_invalid");
  });
});

describe("stock in on an item with no cost (#321)", () => {
  const noCost: ExistingProduct = { ...existing, cost: null };
  const codes = (r: { errors: { code: string }[] }) => r.errors.map((e) => e.code);
  const row = (extra: Record<string, unknown>) => normalizeRow({ sku: "A1", price: 10, ...extra }).row!;
  it("refuses a row that adds stock to an item with no cost and gives none", () => {
    expect(codes(decideAction(row({ stock: 8 }), noCost))).toEqual(["cost_required"]);
    const ex = { variantId: "x", productId: "p", price: 10, onHand: 2, trackStock: true, cost: null };
    expect(codes(decideVariantAction(row({ stock: 3 }), ex))).toEqual(["cost_required"]);
  });
  it("accepts the same row with a cost, a stock that does not go up, or an item with a cost", () => {
    expect(codes(decideAction(row({ stock: 8, cost: 3 }), noCost))).toEqual([]);
    expect(codes(decideAction(row({ stock: 2 }), noCost))).toEqual([]);
    expect(codes(decideAction(row({ stock: 8 }), existing))).toEqual([]);
    expect(codes(decideAction(row({ stock: 8 }), { ...noCost, trackStock: false }))).toEqual([]);
  });
});
