import { describe, expect, it } from "vitest";
import { resolveAdjustTarget, type BarcodeDb } from "../../src/services/stock-adjust";

const db = (rows: any[] | null): BarcodeDb => ({
  from: () => ({ select: () => ({ eq: async () => ({ data: rows }) }) }),
});

describe("resolveAdjustTarget", () => {
  it("passes through when no barcode is given", async () => {
    const r = await resolveAdjustTarget(db(null), { variant_id: "v1", quantity_delta: 3 });
    expect(r).toEqual({ ok: true, variantId: "v1", quantityDelta: 3 });
  });

  it("derives variant and quantity from a single-match barcode and pack size", async () => {
    const r = await resolveAdjustTarget(db([{ variant_id: "v1", pack_quantity: 12 }]), { barcode: " 123 ", pack_count: 2 });
    expect(r).toEqual({ ok: true, variantId: "v1", quantityDelta: 24 });
  });

  it("keeps an explicit quantity_delta", async () => {
    const r = await resolveAdjustTarget(db([{ variant_id: "v1", pack_quantity: 12 }]), { barcode: "123", quantity_delta: 5 });
    expect(r).toEqual({ ok: true, variantId: "v1", quantityDelta: 5 });
  });

  it("rejects an ambiguous barcode without variant_id", async () => {
    const r = await resolveAdjustTarget(db([{ variant_id: "a" }, { variant_id: "b" }]), { barcode: "123" });
    expect(r).toMatchObject({ ok: false, status: 400, body: { candidates: ["a", "b"] } });
  });

  it("rejects a barcode that belongs to another variant", async () => {
    const r = await resolveAdjustTarget(db([{ variant_id: "a" }]), { barcode: "123", variant_id: "z" });
    expect(r).toMatchObject({ ok: false, status: 400 });
  });
});
