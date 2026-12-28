import { describe, it, expect } from "vitest";
import { needsOptionChoice, summarizeAvailability } from "@/lib/storefront/option-choice";

describe("needsOptionChoice", () => {
  it("is false for 0, 1, null and undefined variant counts (quick-add unchanged)", () => {
    expect(needsOptionChoice(0)).toBe(false);
    expect(needsOptionChoice(1)).toBe(false);
    expect(needsOptionChoice(null)).toBe(false);
    expect(needsOptionChoice(undefined)).toBe(false);
  });

  it("is true for more than one active variant", () => {
    expect(needsOptionChoice(2)).toBe(true);
    expect(needsOptionChoice(5)).toBe(true);
  });
});

describe("summarizeAvailability", () => {
  it("sums quantities and counts rows per product", () => {
    const summary = summarizeAvailability([
      { product_id: "a", available_quantity: 3 },
      { product_id: "a", available_quantity: 4 },
      { product_id: "b", available_quantity: 0 },
    ]);
    expect(summary.get("a")).toEqual({ available: 7, variantCount: 2 });
    expect(summary.get("b")).toEqual({ available: 0, variantCount: 1 });
  });

  it("makes the product unlimited (null) when any variant row is null, wherever it sits", () => {
    const summary = summarizeAvailability([
      { product_id: "a", available_quantity: 2 },
      { product_id: "a", available_quantity: null },
      { product_id: "a", available_quantity: 5 },
      { product_id: "b", available_quantity: null },
      { product_id: "b", available_quantity: 1 },
    ]);
    expect(summary.get("a")).toEqual({ available: null, variantCount: 3 });
    expect(summary.get("b")).toEqual({ available: null, variantCount: 2 });
  });

  it("returns an empty map for no rows and omits products without rows", () => {
    const summary = summarizeAvailability([]);
    expect(summary.size).toBe(0);
    expect(summary.has("missing")).toBe(false);
  });
});
