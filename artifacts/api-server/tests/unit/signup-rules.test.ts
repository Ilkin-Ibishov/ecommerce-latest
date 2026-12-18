import { describe, it, expect } from "vitest";
import { cleanOwnerName, normalizeSlug, slugProblem } from "../../src/lib/signup-rules";

describe("signup rules", () => {
  it("accepts a normal slug", () => expect(slugProblem("my-shop-1")).toBeNull());
  it.each(["ab", "-shop", "shop-", "a_b_c", "my--shop", "x".repeat(31), "Shop!"])("rejects %s", (s) =>
    expect(slugProblem(s)).toBe("invalid"));
  it.each(["www", "admin", "api"])("reserves %s", (s) => expect(slugProblem(s)).toBe("reserved"));
  it("normalizes slug input", () => {
    expect(normalizeSlug("  MyShop ")).toBe("myshop");
    expect(normalizeSlug(42)).toBe("");
  });
  it("cleans owner names", () => {
    expect(cleanOwnerName("  Ali   Veli ")).toBe("Ali Veli");
    expect(cleanOwnerName("A")).toBeNull();
    expect(cleanOwnerName(null)).toBeNull();
  });
});
