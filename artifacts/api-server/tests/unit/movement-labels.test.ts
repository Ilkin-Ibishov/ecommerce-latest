import { describe, it, expect, vi, beforeEach } from "vitest";

const warn = vi.hoisted(() => vi.fn());
vi.mock("../../src/lib/logger", () => ({ logger: { warn, info: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

import { resolveMovementReferenceLabels, type MovementLabelClient } from "../../src/lib/inventory/movement-labels";

const LINE_ID = "11111111-1111-1111-1111-111111111111";
const REC_ID = "22222222-2222-2222-2222-222222222222";
const ORD_ID = "33333333-3333-3333-3333-333333333333";
const STK_ID = "44444444-4444-4444-4444-444444444444";
const SALE_ID = "55555555-5555-5555-5555-555555555555";

function fakeAdmin(
  tables: Record<string, Array<Record<string, unknown>>>,
  errors: Record<string, { message: string; code?: string }> = {},
): MovementLabelClient {
  return {
    from: (table) => ({
      select: () => ({
        in: async (col, ids) => {
          if (errors[table]) return { data: null, error: errors[table] };
          return {
            data: (tables[table] ?? []).filter((r) => ids.includes(String(r[col]))),
            error: null,
          };
        },
      }),
    }),
  };
}

beforeEach(() => warn.mockClear());

describe("resolveMovementReferenceLabels (#712)", () => {
  it("resolves receipt numbers, order numbers, stocktake numbers and sale numbers in batch", async () => {
    const admin = fakeAdmin({
      goods_receipt_lines: [{ id: LINE_ID, receipt_id: REC_ID }],
      goods_receipts: [{ id: REC_ID, receipt_number: "GR-2026-0007" }],
      orders: [{ id: ORD_ID, order_number: 1004 }],
      stocktakes: [{ id: STK_ID, stocktake_number: "ST-2026-0002" }],
      counter_sales: [{ id: SALE_ID, sale_number: 42 }],
    });

    const labels = await resolveMovementReferenceLabels(admin, [
      { reference_type: "goods_receipt_line", reference_id: LINE_ID },
      { reference_type: "goods_receipt", reference_id: REC_ID },
      { reference_type: "order", reference_id: ORD_ID },
      { reference_type: "stocktake", reference_id: STK_ID },
      { reference_type: "counter_sale", reference_id: SALE_ID },
      { reference_type: "order", reference_id: "not-a-uuid" },
    ]);

    expect(labels.get(`goods_receipt_line:${LINE_ID}`)).toBe("GR-2026-0007");
    expect(labels.get(`goods_receipt:${REC_ID}`)).toBe("GR-2026-0007");
    expect(labels.get(`order:${ORD_ID}`)).toBe("#1004");
    expect(labels.get(`stocktake:${STK_ID}`)).toBe("ST-2026-0002");
    expect(labels.get(`counter_sale:${SALE_ID}`)).toBe("#42");
    expect(labels.get("order:not-a-uuid")).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it("logs a warning on query error and still returns labels from healthy tables", async () => {
    const admin = fakeAdmin(
      { orders: [{ id: ORD_ID, order_number: 1009 }] },
      { stocktakes: { message: "permission denied", code: "42501" } },
    );
    const labels = await resolveMovementReferenceLabels(admin, [
      { reference_type: "order", reference_id: ORD_ID },
      { reference_type: "stocktake", reference_id: STK_ID },
    ]);
    expect(labels.get(`order:${ORD_ID}`)).toBe("#1009");
    expect(labels.get(`stocktake:${STK_ID}`)).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ table: "stocktakes", code: "42501", err: "permission denied" }),
      "movement label lookup failed",
    );
  });

  it("runs independent table lookups concurrently", async () => {
    const started: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const admin: MovementLabelClient = {
      from: (table) => ({
        select: () => ({
          in: async () => {
            started.push(table);
            if (started.length === 3) release();
            await gate;
            return { data: [], error: null };
          },
        }),
      }),
    };
    await resolveMovementReferenceLabels(admin, [
      { reference_type: "order", reference_id: ORD_ID },
      { reference_type: "stocktake", reference_id: STK_ID },
      { reference_type: "counter_sale", reference_id: SALE_ID },
    ]);
    expect(started.sort()).toEqual(["counter_sales", "orders", "stocktakes"]);
  });
});
