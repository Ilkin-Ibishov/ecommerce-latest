import { describe, it, expect } from "vitest";
import {
  decideAction, normalizeRow, parseNumber, pickSlug, slugify, type ExistingProduct,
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
    expect(row).toMatchObject({ sku: "A1", name: "Çay", price: 12.5, stock: 3, trackStock: true, categories: ["İçkilər", "Qida"] });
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
