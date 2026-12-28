import { describe, it, expect, vi } from "vitest";
import { applyProductMatrixVariants, validateMatrixPayload } from "../../src/lib/inventory/product-create-variants";

describe("validateMatrixPayload (#754 Phase 2)", () => {
  it("accepts a valid Teddy Bear size matrix", () => {
    const res = validateMatrixPayload(
      [{ name: "Ölçü", values: ["30 sm", "50 sm", "100 sm"] }],
      [
        { option_values: ["30 sm"], sku: "TB-30", price: 25, cost_price: 10, stock: 5 },
        { option_values: ["50 sm"], sku: "TB-50", price: 40, cost_price: 18, stock: 3 },
        { option_values: ["100 sm"], sku: "TB-100", price: 85, cost_price: 40, stock: 2 },
      ],
    );
    expect(res).toEqual({ ok: true, optionTypes: [{ name: "Ölçü", values: ["30 sm", "50 sm", "100 sm"] }] });
  });

  it("rejects duplicate option combos, SKUs, barcodes, and unticked zero cost", () => {
    const types = [{ name: "Ölçü", values: ["30 sm", "50 sm"] }];
    expect(validateMatrixPayload(types, [
      { option_values: ["30 sm"], price: 25, cost_price: 10 },
      { option_values: ["30 SM"], price: 30, cost_price: 12 },
    ])).toMatchObject({ ok: false, status: 409, code: "variant_option_combo_exists" });

    expect(validateMatrixPayload(types, [
      { option_values: ["30 sm"], sku: "DUP", price: 25, cost_price: 10 },
      { option_values: ["50 sm"], sku: "dup", price: 30, cost_price: 12 },
    ])).toMatchObject({ ok: false, status: 409, code: "duplicate_sku" });

    expect(validateMatrixPayload(types, [
      { option_values: ["30 sm"], barcode: "12345678", price: 25, cost_price: 10 },
      { option_values: ["50 sm"], barcode: "12345678", price: 30, cost_price: 12 },
    ])).toMatchObject({ ok: false, status: 409, code: "duplicate_barcode" });

    expect(validateMatrixPayload(types, [
      { option_values: ["30 sm"], price: 25, cost_price: 0 },
    ])).toMatchObject({ ok: false, status: 400, code: "cost_free_tick_required" });

    expect(validateMatrixPayload(types, [
      { option_values: ["30 sm"], price: 0, cost_price: 10, track_stock: true },
    ])).toMatchObject({ ok: false, status: 400, code: "invalid_price" });

    // C-1: non-tracked service variant cannot carry opening stock
    expect(validateMatrixPayload(types, [
      { option_values: ["30 sm"], price: 0, cost_price: 0, track_stock: false, stock: 2 },
    ])).toMatchObject({ ok: false, status: 400, code: "non_tracked_stock" });

    // Services with stock 0 and price 0 are allowed
    expect(validateMatrixPayload(types, [
      { option_values: ["30 sm"], price: 0, cost_price: 0, track_stock: false, stock: 0 },
    ])).toMatchObject({ ok: true });

    // M-2: delimiter collision rejected/safe with JSON combo keys
    const pipeTypes = [{ name: "A", values: ["a|b", "a"] }, { name: "B", values: ["c", "b|c"] }];
    expect(validateMatrixPayload(pipeTypes, [
      { option_values: ["a|b", "c"], price: 10, cost_price: 5 },
      { option_values: ["a", "b|c"], price: 12, cost_price: 6 },
    ])).toMatchObject({ ok: true });
  });
});

describe("applyProductMatrixVariants (#754 Phase 2)", () => {
  it("writes options, extra variants, opening costs, and opening stock movements LAST", async () => {
    const ops: string[] = [];
    const movements: Array<{ variant_id: string; quantity_delta: number }> = [];
    const admin = {
      rpc: async (fn: string) => { ops.push(`rpc:${fn}`); return { data: null, error: null }; },
      from: (table: string) => {
        if (table === "product_variants") {
          return {
            select: () => ({ eq: () => ({ eq: () => ({ single: async () => ({ data: { id: "var-0" }, error: null }) }) }) }),
            insert: () => ({ select: () => ({ single: async () => { ops.push("insert:variant"); return { data: { id: "var-1" }, error: null }; } }) }),
          };
        }
        if (table === "product_option_types") {
          return { insert: () => ({ select: () => ({ single: async () => { ops.push("insert:opt_type"); return { data: { id: "ot-1" }, error: null }; } }) }) };
        }
        if (table === "product_option_values") {
          return {
            insert: (rows: Array<{ value: string }>) => ({
              select: async () => {
                ops.push("insert:opt_values");
                return { data: rows.map((r, i) => ({ id: `ov-${i}`, value: r.value })), error: null };
              },
            }),
          };
        }
        if (table === "variant_option_values") {
          return { insert: async () => { ops.push("insert:var_opt"); return { error: null }; } };
        }
        if (table === "stock_movements") {
          return {
            insert: async (m: { variant_id: string; quantity_delta: number }) => {
              ops.push("insert:movement");
              movements.push(m);
              return { error: null };
            },
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };

    const res = await applyProductMatrixVariants(
      admin as never,
      "prod-1",
      [{ name: "Ölçü", values: ["30 sm", "50 sm"] }],
      [
        { option_values: ["30 sm"], price: 25, cost_price: 10, stock: 5 },
        { option_values: ["50 sm"], price: 40, cost_price: 18, stock: 3 },
      ],
      "admin-1",
    );
    expect(res).toEqual({ ok: true });
    expect(ops).toEqual([
      "insert:opt_type",
      "insert:opt_values",
      "insert:var_opt",
      "insert:variant",
      "insert:var_opt",
      "rpc:set_opening_cost",
      "insert:movement",
      "insert:movement",
    ]);
    expect(movements).toEqual([
      expect.objectContaining({ variant_id: "var-0", quantity_delta: 5 }),
      expect.objectContaining({ variant_id: "var-1", quantity_delta: 3 }),
    ]);
  });

  it("stops cleanly and allows product cleanup when a variant insert fails before movements", async () => {
    const admin = {
      rpc: vi.fn(),
      from: (table: string) => {
        if (table === "product_variants") {
          return {
            select: () => ({ eq: () => ({ eq: () => ({ single: async () => ({ data: { id: "var-0" }, error: null }) }) }) }),
            insert: () => ({ select: () => ({ single: async () => ({ data: null, error: { code: "23505" } }) }) }),
          };
        }
        if (table === "product_option_types") {
          return { insert: () => ({ select: () => ({ single: async () => ({ data: { id: "ot-1" }, error: null }) }) }) };
        }
        if (table === "product_option_values") {
          return { insert: (rows: Array<{ value: string }>) => ({ select: async () => ({ data: rows.map((r, i) => ({ id: `ov-${i}`, value: r.value })), error: null }) }) };
        }
        if (table === "variant_option_values") return { insert: async () => ({ error: null }) };
        throw new Error(`Unexpected table: ${table}`);
      },
    };
    const res = await applyProductMatrixVariants(
      admin as never,
      "prod-1",
      [{ name: "Ölçü", values: ["30 sm", "50 sm"] }],
      [
        { option_values: ["30 sm"], price: 25, cost_price: 10, stock: 5 },
        { option_values: ["50 sm"], price: 40, cost_price: 18, stock: 3 },
      ],
      "admin-1",
    );
    expect(res).toMatchObject({ ok: false, canCleanupProduct: true });
    expect(admin.rpc).not.toHaveBeenCalled();
  });
});
