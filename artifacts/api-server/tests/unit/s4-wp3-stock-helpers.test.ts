import { describe, expect, it } from "vitest";
import { variantHasCost, writeOffNote, WRITE_OFF_REASONS } from "../../src/services/stock-adjust";
import { stockItemsFromDetail } from "../../src/lib/stock-item-errors";
import { bakuWeek } from "../../src/routes/admin/loss-report";
import { TITLE_LOOKUP_CHUNK, variantTitles } from "../../src/routes/admin/stocktakes-shared";

describe("S4 write-off notes (rules §6)", () => {
  it("offers the six reasons and no theft code", () => {
    expect([...WRITE_OFF_REASONS]).toEqual(["damaged", "lost", "expired", "sample_gift", "personal_use", "decor"]);
  });
  it("stores the code alone or the code and the trimmed text", () => {
    expect(writeOffNote("lost", null)).toBe("lost");
    expect(writeOffNote("lost", "   ")).toBe("lost");
    expect(writeOffNote("damaged", " box crushed ")).toBe("damaged: box crushed");
  });
});

describe("#321 variantHasCost", () => {
  it("needs the free tick, an opening cost, an average or a cost price", () => {
    expect(variantHasCost(null)).toBe(false);
    expect(variantHasCost({ cost_is_free: false, opening_cost: null, avg_cost: null, cost_price: 0 })).toBe(false);
    expect(variantHasCost({ cost_is_free: false, opening_cost: null, avg_cost: "0", cost_price: "0.00" })).toBe(false);
    expect(variantHasCost({ cost_is_free: true, opening_cost: null, avg_cost: null, cost_price: 0 })).toBe(true);
    // Audit finding 1: an opening cost of 0 without the free tick is no cost.
    expect(variantHasCost({ cost_is_free: false, opening_cost: 0, avg_cost: null, cost_price: 0 })).toBe(false);
    expect(variantHasCost({ cost_is_free: false, opening_cost: 3, avg_cost: null, cost_price: 0 })).toBe(true);
    expect(variantHasCost({ cost_is_free: false, opening_cost: null, avg_cost: "2.5", cost_price: 0 })).toBe(true);
    expect(variantHasCost({ cost_is_free: false, opening_cost: null, avg_cost: null, cost_price: "4" })).toBe(true);
  });
});

describe("stockItemsFromDetail", () => {
  it("reads the DETAIL list and drops what is not an item", () => {
    const detail = JSON.stringify([{ variant_id: "a", sku: "S1", title: "T", on_hand: "2.000" }, { sku: "x" }, 3]);
    expect(stockItemsFromDetail(detail)).toEqual([{ variant_id: "a", sku: "S1", title: "T", on_hand: 2 }]);
    expect(stockItemsFromDetail("not json")).toEqual([]);
    expect(stockItemsFromDetail(undefined)).toEqual([]);
    expect(stockItemsFromDetail('{"variant_id":"a"}')).toEqual([]);
  });
});

describe("bakuWeek (G-S4-6)", () => {
  it("is Monday to Sunday in Baku time", () => {
    // Wednesday 2026-01-07 12:00 UTC
    expect(bakuWeek(Date.UTC(2026, 0, 7, 12))).toEqual({ from: "2026-01-05", to: "2026-01-11" });
    // Sunday 2026-01-11 21:00 UTC is already Monday 01:00 in Baku
    expect(bakuWeek(Date.UTC(2026, 0, 11, 21))).toEqual({ from: "2026-01-12", to: "2026-01-18" });
    // Sunday 2026-01-11 19:59 UTC is still Sunday in Baku
    expect(bakuWeek(Date.UTC(2026, 0, 11, 19, 59))).toEqual({ from: "2026-01-05", to: "2026-01-11" });
  });
});

describe("variantTitles", () => {
  it("looks titles up in chunks so a long uncounted list never makes one over-long URL", async () => {
    const asked: number[] = [];
    const db = {
      from: () => ({
        select: () => ({
          in: async (_col: string, ids: string[]) => {
            asked.push(ids.length);
            return { data: ids.map((id) => ({ id, sku: null, products: { product_translations: [{ lang_code: "az", title: `T ${id}` }] } })), error: null };
          },
        }),
      }),
    };
    const ids = Array.from({ length: TITLE_LOOKUP_CHUNK * 2 + 5 }, (_, i) => `v${i}`);
    const { titles, error } = await variantTitles(db, ids);
    expect(error).toBeNull();
    expect(asked).toEqual([TITLE_LOOKUP_CHUNK, TITLE_LOOKUP_CHUNK, 5]);
    expect(titles.get("v204")).toBe("T v204");
  });
});
