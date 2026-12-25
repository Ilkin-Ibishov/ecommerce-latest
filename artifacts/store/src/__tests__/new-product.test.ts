import { describe, it, expect } from "vitest";
import { ApiError } from "@/lib/api-client";
import { checkNewProduct, newProductBody, newProductForm, newProductProblem, type NewProductForm } from "@/lib/new-product";

const good: NewProductForm = { title: "Vaza QA", barcode: "", categoryId: "c-1", price: "42", cost: "15.5", free: false, quantity: "3" };
const check = (over: Partial<NewProductForm>) => checkNewProduct({ ...good, ...over });

describe("a product created from a receipt", () => {
  it("a scan code fills the barcode, any other text the name; the typed numbers come along", () => {
    expect(newProductForm({ name: "4760009999999", quantity: 4, unitCost: 12.5 })).toMatchObject({ title: "", barcode: "4760009999999", quantity: "4", cost: "12.5" });
    expect(newProductForm({ name: " Vaza 12 ", quantity: 1, unitCost: undefined })).toMatchObject({ title: "Vaza 12", barcode: "", quantity: "1", cost: "" });
  });

  it("accepts a filled form", () => expect(check({})).toEqual({}));

  it("names each missing or wrong field", () => {
    expect(check({ title: " ", categoryId: "", price: "", cost: "", quantity: "" })).toEqual({
      title: "missing", category: "missing", price: "invalid", cost: "invalid", quantity: "invalid",
    });
    expect(check({ title: "!!!" })).toEqual({ title: "missing" });
    expect(check({ price: "0" })).toEqual({ price: "invalid" });
    expect(check({ price: "10000000", cost: "10000000" })).toEqual({ price: "tooHigh", cost: "tooHigh" });
    for (const quantity of ["0", "1.5", "1000000", "-1"]) expect(check({ quantity })).toEqual({ quantity: "invalid" });
  });

  it("AC 4: a cost of 0 needs the tick; no cost is not 0", () => {
    expect(check({ cost: "0" })).toEqual({ cost: "needsTick" });
    expect(check({ cost: "0", free: true })).toEqual({});
    expect(check({ cost: "", free: true })).toEqual({ cost: "invalid" });
  });

  it("sends the invoice cost as the opening cost, no stock, and the tick only at 0", () => {
    expect(newProductBody({ ...good, title: " Qırmızı Şüşə Vaza ", barcode: " 4760009999999 ", free: true })).toEqual({
      slug: "qirmizi-suse-vaza", barcode: "4760009999999", barcode_source: "manufacturer", price: 42, stock: 0, cost_price: 15.5,
      translations: [{ lang_code: "az", title: "Qırmızı Şüşə Vaza" }], category_ids: ["c-1"],
    });
    expect(newProductBody({ ...good, cost: "0", free: true })).toMatchObject({ barcode: null, cost_price: 0, cost_is_free: true });
  });

  it("tells the refusals apart", () => {
    expect(newProductProblem(new ApiError("x", 409, { code: "products_slug_key" }))).toBe("nameTaken");
    expect(newProductProblem(new ApiError("x", 409, { code: "variant_barcodes_store_barcode_key" }))).toBe("barcodeTaken");
    expect(newProductProblem(new ApiError("Plan limit reached", 403, { body: { reason: "plan_limit" } }))).toBe("planLimit");
    expect(newProductProblem(new ApiError("plan_limit_reached", 403))).toBe("planLimit");
    expect(newProductProblem(new ApiError("boom", 500, { body: null }))).toBe("other");
    expect(newProductProblem(new Error("offline"))).toBe("other");
  });
});
