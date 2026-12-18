// Pins the admin product validators that now extend the generated @workspace/api-zod bodies (#139).
import { it, expect } from "vitest";
import { CreateProductSchema, UpdateProductStockSchema } from "../../src/routes/admin/schemas";
import { UpdateProductPriceBody } from "@workspace/api-zod";
const base = { slug: "phone-case", price: 10 };
it("product schema rules", () => {
  expect(CreateProductSchema.safeParse(base).success).toBe(true);
  expect(CreateProductSchema.safeParse({ ...base, slug: " phone-case " }).success).toBe(true);
  expect(CreateProductSchema.safeParse({ ...base, slug: "Bad Slug" }).success).toBe(false);
  expect(CreateProductSchema.safeParse({ ...base, price: 0 }).success).toBe(false);
  expect(CreateProductSchema.safeParse({ ...base, original_price: 5 }).success).toBe(false);
  expect(CreateProductSchema.safeParse({ ...base, is_on_sale: true }).success).toBe(false);
  expect(CreateProductSchema.safeParse({ ...base, is_on_sale: true, original_price: 20 }).success).toBe(true);
  expect(CreateProductSchema.safeParse({ ...base, translations: [{ lang_code: "az", title: "a" }, { lang_code: "az", title: "b" }] }).success).toBe(false);
  expect(CreateProductSchema.safeParse({ ...base, sku: null, brand: null, low_stock_threshold: null }).success).toBe(true);
  expect(UpdateProductStockSchema.safeParse({ stock: 3, reason: "  damage_write_off  " }).data?.reason).toBe("damage_write_off");
  // Stock audit AR-05: a quick edit is only a correction or a write-off, so free text is refused.
  expect(UpdateProductStockSchema.safeParse({ stock: 3, reason: "x" }).success).toBe(false);
  expect(UpdateProductStockSchema.safeParse({ stock: -1 }).success).toBe(false);
  expect(UpdateProductPriceBody.safeParse({ price: 5, original_price: null }).success).toBe(true);
});
