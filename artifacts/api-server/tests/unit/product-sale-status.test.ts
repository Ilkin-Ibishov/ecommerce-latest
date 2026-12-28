import { describe, expect, it } from "vitest";
import { productSaleRefusal } from "../../src/services/product-sale-status";

// §2, #772: one rule for where a product sells by its status.
describe("productSaleRefusal", () => {
  it("sells active everywhere, hidden only by phone or at the till, archived nowhere", () => {
    expect(productSaleRefusal("active", "online")).toBeNull();
    expect(productSaleRefusal(undefined, "online")).toBeNull();
    expect(productSaleRefusal("hidden", "online")).toBe("product_not_for_sale");
    expect(productSaleRefusal("archived", "online")).toBe("product_not_for_sale");
    expect(productSaleRefusal("hidden", "manual")).toBeNull();
    expect(productSaleRefusal("archived", "manual")).toBe("product_archived");
  });
});
