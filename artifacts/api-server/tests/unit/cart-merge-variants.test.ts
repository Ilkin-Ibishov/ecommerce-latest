import { describe, it, expect } from "vitest";
import { mergeGuestCart, MAX_QUANTITY } from "../../src/lib/cart-merge";

describe("mergeGuestCart with variants (#754 Phase 3)", () => {
  it("keeps distinct variants of the same product as separate lines", () => {
    const res = mergeGuestCart(
      [{ product_id: "teddy", variant_id: "v-30", quantity: 2 }],
      [{ product_id: "teddy", variant_id: "v-50", quantity: 1 }],
    );
    expect(res.mergedCart).toEqual([
      { product_id: "teddy", variant_id: "v-30", quantity: 2 },
      { product_id: "teddy", variant_id: "v-50", quantity: 1 },
    ]);
  });

  it("adds quantities for matching product+variant and caps at MAX_QUANTITY", () => {
    const res = mergeGuestCart(
      [{ product_id: "teddy", variant_id: "v-30", quantity: 60 }],
      [{ product_id: "teddy", variant_id: "v-30", quantity: 55 }],
    );
    expect(res.mergedCart).toEqual([
      { product_id: "teddy", variant_id: "v-30", quantity: MAX_QUANTITY },
    ]);
  });
});
