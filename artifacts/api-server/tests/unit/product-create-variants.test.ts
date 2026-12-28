import { describe, it, expect } from "vitest";
import { toMatrixRpcVariants, validateMatrixPayload } from "../../src/lib/inventory/product-create-variants";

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

// #785: the writes moved into one database function, admin_create_product_with_variants. Its order (costs before
// opening stock) and its rollback are proved in supabase/tests/variant_write_sync.test.sql; these cases check the
// rows the API sends it.
describe("toMatrixRpcVariants (#785)", () => {
  it("sends option values as indexes, costs and opening stock for every row, the default row first", () => {
    const rows = toMatrixRpcVariants(
      [{ name: "Ölçü", values: ["30 sm", "50 sm"] }],
      [
        { option_values: ["30 sm"], price: 25, cost_price: 10, stock: 5 },
        { option_values: ["50 sm"], price: 40, cost_price: 18, stock: 3 },
      ],
    );
    expect(rows).toEqual([
      expect.objectContaining({ option_value_indexes: [0], price: 25, cost_price: 10, stock: 5, track_stock: true, unit_of_measure: "pcs" }),
      expect.objectContaining({ option_value_indexes: [1], price: 40, cost_price: 18, stock: 3, track_stock: true, unit_of_measure: "pcs" }),
    ]);
  });

  it("trims SKU and barcode, folds option labels, and ticks free only for a zero cost", () => {
    const [row] = toMatrixRpcVariants(
      [{ name: "Rəng", values: ["Qırmızı", "İsti"] }],
      [{ option_values: [" isti "], sku: "  T-1 ", barcode: " 2000000000015 ", price: 5, cost_price: 0, cost_is_free: true, stock: 0 }],
    );
    expect(row).toMatchObject({ sku: "T-1", barcode: "2000000000015", option_value_indexes: [1], cost_is_free: true });
    expect(row!.barcode_source).toMatch(/^(internal|manufacturer)$/);
    const [paid] = toMatrixRpcVariants([{ name: "Rəng", values: ["Qırmızı"] }], [{ option_values: ["Qırmızı"], price: 5, cost_price: 2, cost_is_free: true }]);
    expect(paid).toMatchObject({ sku: null, barcode: null, barcode_source: null, cost_is_free: false });
  });
});
