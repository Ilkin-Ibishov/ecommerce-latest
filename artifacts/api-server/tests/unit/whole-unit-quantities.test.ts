import { describe, expect, it } from "vitest";
import { addReceiptLineSchema, updateReceiptLineSchema } from "../../src/routes/admin/receipt-lines";
import { addStocktakeLineSchema, updateStocktakeLineSchema } from "../../src/routes/admin/stocktake-lines";

const VARIANT_ID = "11111111-1111-4111-8111-111111111111";

describe("whole-unit quantities for receipts and stocktakes (#408)", () => {
  it("rejects fractional quantities on goods receipt line add and update", () => {
    expect(addReceiptLineSchema.safeParse({ variant_id: VARIANT_ID, quantity: 2.5 }).success).toBe(false);
    expect(addReceiptLineSchema.safeParse({ variant_id: VARIANT_ID, quantity: 0 }).success).toBe(false);
    expect(addReceiptLineSchema.safeParse({ variant_id: VARIANT_ID, quantity: 3 }).success).toBe(true);

    expect(updateReceiptLineSchema.safeParse({ quantity: 1.5 }).success).toBe(false);
    expect(updateReceiptLineSchema.safeParse({ quantity: 0 }).success).toBe(false);
    expect(updateReceiptLineSchema.safeParse({ quantity: 4 }).success).toBe(true);
    expect(updateReceiptLineSchema.safeParse({ unit_cost: 12.5 }).success).toBe(true);
  });

  it("rejects fractional counted_quantity on stocktake line add and update", () => {
    expect(addStocktakeLineSchema.safeParse({ variant_id: VARIANT_ID, counted_quantity: 2.5 }).success).toBe(false);
    expect(addStocktakeLineSchema.safeParse({ variant_id: VARIANT_ID, counted_quantity: -1 }).success).toBe(false);
    expect(addStocktakeLineSchema.safeParse({ variant_id: VARIANT_ID, counted_quantity: 0 }).success).toBe(true);
    expect(addStocktakeLineSchema.safeParse({ variant_id: VARIANT_ID, counted_quantity: 5 }).success).toBe(true);

    expect(updateStocktakeLineSchema.safeParse({ counted_quantity: 0.5 }).success).toBe(false);
    expect(updateStocktakeLineSchema.safeParse({ counted_quantity: -1 }).success).toBe(false);
    expect(updateStocktakeLineSchema.safeParse({ counted_quantity: 0 }).success).toBe(true);
    expect(updateStocktakeLineSchema.safeParse({ counted_quantity: 7 }).success).toBe(true);
  });
});
