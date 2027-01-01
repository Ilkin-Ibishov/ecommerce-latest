import { describe, it, expect } from "vitest";
import { priceLines } from "../../src/services/order-lines-price";

type Db = Parameters<typeof priceLines>[0];

// Fake of db.from("products").select(...).in(...): returns the given product rows.
function makeDb(products: unknown[]): Db {
  return {
    from: (table: string) => {
      if (table !== "products") throw new Error(`unexpected table ${table}`);
      return { select: () => ({ in: async () => ({ data: products, error: null }) }) };
    },
  } as unknown as Db;
}

const PRODUCT = {
  id: "p-shirt",
  price: 20,
  status: "active",
  product_translations: [{ lang_code: "az", title: "Köynək" }],
  product_variants: [
    {
      id: "v-red-l",
      price: 25,
      sku: "SHIRT-RED-L",
      is_default: true,
      variant_option_values: [
        { product_option_values: { value: "L", product_option_types: { name: "Size", sort_order: 2 } } },
        { product_option_values: { value: "Qırmızı", product_option_types: { name: "Colour", sort_order: 1 } } },
      ],
    },
  ],
};

describe("priceLines", () => {
  it("stores the variant option label in variant_title_snapshot, as online orders do", async () => {
    const r = await priceLines(makeDb([PRODUCT]), [{ product_id: "p-shirt", variant_id: "v-red-l", quantity: 2 }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.items[0]).toMatchObject({
      variant_id: "v-red-l",
      product_title_snapshot: "Köynək",
      variant_title_snapshot: "Qırmızı · L",
      sku_snapshot: "SHIRT-RED-L",
      product_price_snapshot: 25,
    });
  });

  it("falls back to the product title when the variant has no option values", async () => {
    const plain = { ...PRODUCT, product_variants: [{ id: "v-1", price: 20, sku: null, is_default: true }] };
    const r = await priceLines(makeDb([plain]), [{ product_id: "p-shirt", quantity: 1 }]);
    expect(r.ok && r.items[0].variant_title_snapshot).toBe("Köynək");
  });
});
