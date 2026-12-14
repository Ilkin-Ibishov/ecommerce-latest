import { describe, expect, it } from "vitest";
import {
  countWindow,
  latestSnapshotLine,
  movedBetweenCounts,
  stocktakeZoneKey,
  timestampMicros,
  zonesNeedOwner,
} from "../../src/lib/stocktake-variance-rules";
import { variantHasCost } from "../../src/services/stock-adjust";
import { refuseOpeningCosts } from "../../src/lib/stocktake-opening-costs";
import { openingCostsSchema, postStocktakeSchema } from "../../src/routes/admin/stocktakes-shared";

const UUID = "00000000-0000-4000-8000-000000000001";

describe("S4 audit finding 6: zones compare like public.stocktake_zone_key", () => {
  it("trims, collapses spaces and lower-cases the Azerbaijani way", () => {
    expect(stocktakeZoneKey("Rəf 1")).toBe("rəf 1");
    expect(stocktakeZoneKey(" rəf \t 1 ")).toBe("rəf 1");
    expect(stocktakeZoneKey("IŞIQ İÇİ")).toBe(stocktakeZoneKey("ışıq içi"));
    expect(stocktakeZoneKey("a  b")).toBe("a b");
    expect(stocktakeZoneKey("  ")).toBeNull();
    expect(stocktakeZoneKey(null)).toBeNull();
  });
  it("asks the owner when two lines share a zone or have none, not for different zones", () => {
    expect(zonesNeedOwner([{ location_note: "Rəf 1" }, { location_note: "rəf  1" }])).toBe(true);
    expect(zonesNeedOwner([{ location_note: "Rəf 1" }, { location_note: null }])).toBe(true);
    expect(zonesNeedOwner([{ location_note: "Rəf 1" }, { location_note: "Rəf 2" }])).toBe(false);
  });
});

describe("S4 audit finding 5: the review page reads snapshots as post_stocktake does", () => {
  it("keeps the microseconds Postgres sends", () => {
    expect(timestampMicros("2026-12-14T10:00:00.123456+00:00") - timestampMicros("2026-12-14T10:00:00.123+00:00")).toBe(456);
    expect(timestampMicros("2026-12-14T14:00:00+04:00")).toBe(timestampMicros("2026-12-14T10:00:00Z"));
  });
  it("takes the latest snapshot by captured_at, then line created_at, then id", () => {
    const a = { id: "a", created_at: "2026-12-14T10:00:00Z", captured_at: "2026-12-14T10:04:00Z" };
    const b = { id: "b", created_at: "2026-12-14T10:02:00Z", captured_at: "2026-12-14T10:02:00Z" };
    expect(latestSnapshotLine([a, b])?.id).toBe("a");
    const c = { id: "c", created_at: "2026-12-14T10:02:00Z", captured_at: "2026-12-14T10:04:00Z" };
    expect(latestSnapshotLine([a, c])?.id).toBe("c");
    const d = { ...c, id: "d" };
    expect(latestSnapshotLine([d, c])?.id).toBe("d");
  });
  it("finds a movement strictly between the first and last count of the item", () => {
    const lines = [
      { captured_at: "2026-12-14T10:04:00.000002+00:00" },
      { captured_at: "2026-12-14T10:02:00+00:00" },
    ];
    const w = countWindow(lines);
    expect(w).toEqual({ start: "2026-12-14T10:02:00+00:00", end: "2026-12-14T10:04:00.000002+00:00" });
    expect(movedBetweenCounts(w, [{ created_at: "2026-12-14T10:03:00+00:00" }])).toBe(true);
    expect(movedBetweenCounts(w, [{ created_at: "2026-12-14T10:04:00.000001+00:00" }])).toBe(true);
    expect(movedBetweenCounts(w, [{ created_at: "2026-12-14T10:04:00.000002+00:00" }])).toBe(false);
    expect(movedBetweenCounts(w, [{ created_at: "2026-12-14T10:01:00+00:00" }])).toBe(false);
    expect(countWindow([{ captured_at: "2026-12-14T10:02:00+00:00" }])).toBeNull();
    expect(movedBetweenCounts(null, [{ created_at: "2026-12-14T10:03:00+00:00" }])).toBe(false);
  });
});

describe("S4 audit finding 1: a cost row of 0 without the free tick is no cost", () => {
  it("counts an opening cost only above 0", () => {
    expect(variantHasCost({ cost_is_free: false, opening_cost: 0, avg_cost: null, cost_price: 0 })).toBe(false);
    expect(variantHasCost({ cost_is_free: false, opening_cost: "0.00", avg_cost: "0", cost_price: "0" })).toBe(false);
    expect(variantHasCost({ cost_is_free: true, opening_cost: 0, avg_cost: 0, cost_price: 0 })).toBe(true);
    expect(variantHasCost({ cost_is_free: false, opening_cost: "3.00", avg_cost: null, cost_price: 0 })).toBe(true);
  });
  it("lets the opening cost carry the free tick", () => {
    const body = { costs: [{ variant_id: UUID, opening_unit_cost: 0, cost_is_free: true }] };
    expect(openingCostsSchema.parse(body).costs[0]?.cost_is_free).toBe(true);
    expect(openingCostsSchema.safeParse({ costs: [{ variant_id: UUID, opening_unit_cost: 0 }] }).success).toBe(true);
  });
});

describe("S4 audit finding 2: the confirm holds the quantities the owner saw", () => {
  it("takes {variant_id, on_hand} items and refuses bare ids", () => {
    expect(postStocktakeSchema.safeParse({ confirmed_uncounted: [{ variant_id: UUID, on_hand: 3 }] }).success).toBe(true);
    expect(postStocktakeSchema.safeParse({ confirmed_uncounted: [UUID] }).success).toBe(false);
    expect(postStocktakeSchema.safeParse({ confirmed_uncounted: [{ variant_id: UUID }] }).success).toBe(false);
    expect(postStocktakeSchema.safeParse({}).success).toBe(true);
  });
});

describe("S4 audit findings 1 and 4: saving an opening count's opening costs", () => {
  const lookup = {
    costs: [
      { variant_id: "has", cost_is_free: false, opening_cost: "5.00", avg_cost: "5", cost_price: "5" },
      { variant_id: "zero", cost_is_free: false, opening_cost: "0.00", avg_cost: "0", cost_price: "0" },
    ],
    items: new Map([["has", { sku: "S-HAS", title: "Has" }], ["new", { sku: "S-NEW", title: null }]]),
  };
  it("refuses an item that already has a cost (ST062, named)", () => {
    expect(refuseOpeningCosts([{ variant_id: "has", opening_unit_cost: 3 }, { variant_id: "new", opening_unit_cost: 2 }], lookup))
      .toEqual({ status: 409, body: { error: "cost_immutable", code: "ST062", items: [{ variant_id: "has", sku: "S-HAS", title: "Has" }] } });
  });
  it("refuses 0 without the free tick (ST061), takes it with the tick, and a 0-without-tick row is no cost", () => {
    expect(refuseOpeningCosts([{ variant_id: "new", opening_unit_cost: 0 }], lookup)?.body)
      .toEqual({ error: "cost_free_tick_required", code: "ST061", items: [{ variant_id: "new", sku: "S-NEW", title: null }] });
    expect(refuseOpeningCosts([{ variant_id: "new", opening_unit_cost: 0, cost_is_free: true }], lookup)).toBeNull();
    expect(refuseOpeningCosts([{ variant_id: "zero", opening_unit_cost: 4 }], lookup)).toBeNull();
  });
});
