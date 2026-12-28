import { describe, it, expect } from "vitest";
import { variantTitle } from "../../src/lib/variant-title";

const opt = (value: string, name: string, sort_order: number) => ({
  product_option_values: { value, product_option_types: { name, sort_order } },
});

describe("variantTitle", () => {
  it("falls back to the product title when the variant has no option values", () => {
    expect(variantTitle(undefined, "Teddy Bear")).toBe("Teddy Bear");
    expect(variantTitle([], "Teddy Bear")).toBe("Teddy Bear");
    expect(variantTitle(null, "Teddy Bear")).toBe("Teddy Bear");
  });

  it("joins two options ordered by option sort_order, then name", () => {
    const rows = [opt("L", "Size", 2), opt("Red", "Colour", 1)];
    expect(variantTitle(rows, "Shirt")).toBe("Red · L");
  });

  it("breaks sort_order ties by option name", () => {
    const rows = [opt("Blue", "Colour", 1), opt("Small", "Fit", 1)];
    expect(variantTitle(rows, "Shirt")).toBe("Blue · Small");
  });

  it("drops rows with an empty value and falls back when none remain", () => {
    expect(variantTitle([opt("", "Size", 1), opt("Red", "Colour", 2)], "Shirt")).toBe("Red");
    expect(variantTitle([opt("", "Size", 1)], "Shirt")).toBe("Shirt");
  });
});
