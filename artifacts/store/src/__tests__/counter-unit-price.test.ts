import { describe, it, expect } from "vitest";
import { parseUnitPrice, MAX_UNIT_PRICE } from "@/components/admin/counter/counter-input";

describe("parseUnitPrice", () => {
  it("accepts whole and two-decimal prices, comma or dot", () => {
    expect(parseUnitPrice("12")).toBe(12);
    expect(parseUnitPrice(" 12.5 ")).toBe(12.5);
    expect(parseUnitPrice("12,75")).toBe(12.75);
    expect(parseUnitPrice("0")).toBe(0);
  });
  it("rejects negatives, empty, text, 3 decimals and over the limit", () => {
    for (const bad of ["", "-1", "abc", "1.234", "1e3", String(MAX_UNIT_PRICE + 1)]) {
      expect(parseUnitPrice(bad)).toBeNull();
    }
    expect(parseUnitPrice(String(MAX_UNIT_PRICE))).toBe(MAX_UNIT_PRICE);
  });
  it("rejects 0 when allowZero is false", () => {
    expect(parseUnitPrice("0", false)).toBeNull();
    expect(parseUnitPrice("0.00", false)).toBeNull();
    expect(parseUnitPrice("0.01", false)).toBe(0.01);
  });
});
