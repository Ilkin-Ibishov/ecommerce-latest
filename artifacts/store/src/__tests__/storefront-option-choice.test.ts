import { describe, it, expect, vi } from "vitest";
import { needsOptionChoice, resolveProductCtaLabel, summarizeAvailability } from "@/lib/storefront/option-choice";
import { fetchListingSummary } from "@/lib/queries/storefront-reads";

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

describe("resolveProductCtaLabel", () => {
  const t = (key: string) => key;

  it("returns chooseOptions when chooseOptions is true and in stock", () => {
    expect(resolveProductCtaLabel(t, { chooseOptions: true })).toBe("ProductCard.chooseOptions");
    expect(
      resolveProductCtaLabel(t, {
        chooseOptions: true,
        addToCartKey: "StickyBar.addToCart",
      }),
    ).toBe("ProductCard.chooseOptions");
  });

  it("returns outOfStock when sold out even if chooseOptions is true", () => {
    expect(
      resolveProductCtaLabel(t, {
        chooseOptions: true,
        outOfStock: true,
        addToCartKey: "StickyBar.addToCart",
      }),
    ).toBe("StickyBar.outOfStock");
  });

  it("returns the configured add-to-cart key when chooseOptions is false", () => {
    expect(resolveProductCtaLabel(t, { chooseOptions: false })).toBe("ProductCard.addToCart");
    expect(
      resolveProductCtaLabel(t, {
        chooseOptions: false,
        addToCartKey: "StickyBar.addToCart",
      }),
    ).toBe("StickyBar.addToCart");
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

describe("summarizeAvailability fromPrice", () => {
  const rows = (id: string, n: number) => Array.from({ length: n }, () => ({ product_id: id, available_quantity: 1 }));

  it("is the lowest price only when the active variants' prices differ", () => {
    const summary = summarizeAvailability([...rows("same", 2), ...rows("diff", 3)], [
      { product_id: "same", price: 10 },
      { product_id: "same", price: "10.00" },
      { product_id: "diff", price: 30 },
      { product_id: "diff", price: "12.50" },
      { product_id: "diff", price: 20 },
    ]);
    expect(summary.get("same")?.fromPrice).toBeUndefined();
    expect(summary.get("diff")?.fromPrice).toBe(12.5);
  });

  it("ignores zero, negative and non-finite prices", () => {
    const summary = summarizeAvailability(rows("a", 4), [
      { product_id: "a", price: 0 },
      { product_id: "a", price: -1 },
      { product_id: "a", price: "x" },
      { product_id: "a", price: null },
      { product_id: "a", price: 9 },
    ]);
    expect(summary.get("a")?.fromPrice).toBeUndefined();
  });
});

describe("fetchListingSummary", () => {
  it("reads only non-archived variant prices and folds them with availability", async () => {
    const is = vi.fn().mockResolvedValue({ data: [{ product_id: "a", price: 5 }, { product_id: "a", price: 8 }] });
    const availability = { data: [{ product_id: "a", available_quantity: 1 }] };
    const rpc = vi.fn().mockResolvedValue(availability);
    const supabase = {
      rpc,
      from: () => ({ select: () => ({ in: () => ({ is }) }) }),
    } as unknown as Parameters<typeof fetchListingSummary>[0];
    const summary = await fetchListingSummary(supabase, ["a"]);
    expect(rpc).toHaveBeenCalledWith("product_variant_availability_for", { p_product_ids: ["a"] });
    expect(is).toHaveBeenCalledWith("archived_at", null);
    expect(summary.get("a")).toEqual({ available: 1, variantCount: 1, fromPrice: 5 });
  });
});

describe("fetchListingSummary failures", () => {
  type Client = Parameters<typeof fetchListingSummary>[0];
  const rows = [{ product_id: "a", available_quantity: 2 }];
  const client = (rpcAnswer: unknown, priceError: unknown = null) => {
    const view = vi.fn().mockResolvedValue({ data: rows, error: null });
    const supabase = {
      rpc: vi.fn().mockResolvedValue(rpcAnswer),
      from: (table: string) => ({
        select: () => ({
          in: table === "product_variants" ? () => ({ is: async () => ({ data: [], error: priceError }) }) : view,
        }),
      }),
    } as unknown as Client;
    return { supabase, view };
  };

  it("throws on a failed availability or price read, so it is not cached as success", async () => {
    await expect(fetchListingSummary(client({ data: null, error: { code: "57014" } }).supabase, ["a"])).rejects.toEqual({ code: "57014" });
    await expect(fetchListingSummary(client({ data: rows, error: null }, { code: "x" }).supabase, ["a"])).rejects.toEqual({ code: "x" });
  });

  it("reads the old view while the function is not migrated yet", async () => {
    const { supabase, view } = client({ data: null, error: { code: "PGRST202" }, status: 404 });
    const summary = await fetchListingSummary(supabase, ["a"]);
    expect(view).toHaveBeenCalledWith("product_id", ["a"]);
    expect(summary.get("a")?.available).toBe(2);
  });
});
