import { describe, it, expect } from "vitest";
import {
  buildVariantMatrix,
  createMatrixOption,
  matrixComboKey,
  MAX_MATRIX_VARIANTS,
  parseMatrixOptionValues,
  toMatrixApiPayload,
  validateVariantMatrix,
} from "@/pages/admin/product-form/variant-matrix";

describe("variant matrix helpers (#754 Phase 2)", () => {
  it("parses and deduplicates option values case-insensitively", () => {
    expect(parseMatrixOptionValues(" 30 sm, 50 sm, 30 SM, , 100 sm ")).toEqual(["30 sm", "50 sm", "100 sm"]);
  });

  it("uses collision-free combo keys (M-2)", () => {
    expect(matrixComboKey(["a|b", "c"])).not.toBe(matrixComboKey(["a", "b|c"]));
  });

  it("builds Cartesian product and preserves typed row fields across updates", () => {
    const first = buildVariantMatrix(
      [createMatrixOption("Ölçü", "30 sm, 50 sm")],
      [],
      { price: "25", cost: "10", costIsFree: false },
    );
    expect(first.rows).toHaveLength(2);
    expect(first.truncated).toBe(false);

    const edited = first.rows.map((r, i) => (i === 0 ? { ...r, sku: "TB-30", stock: "7" } : r));
    const second = buildVariantMatrix(
      [createMatrixOption("Ölçü", "30 sm, 50 sm"), createMatrixOption("Rəng", "Qəhvəyi, Ağ")],
      [],
      { price: "25", cost: "10", costIsFree: false },
    );
    expect(second.rows).toHaveLength(4);
    expect(second.rows[0]?.optionValues).toEqual(["30 sm", "Qəhvəyi"]);

    const preserved = buildVariantMatrix(
      [createMatrixOption("Ölçü", "30 sm, 50 sm, 100 sm")],
      edited,
      { price: "25", cost: "10", costIsFree: false },
    );
    expect(preserved.rows[0]).toMatchObject({ sku: "TB-30", stock: "7" });
    expect(preserved.rows[2]).toMatchObject({ optionValues: ["100 sm"], price: "25", cost: "10", stock: "0" });
  });

  it("caps matrix at MAX_MATRIX_VARIANTS", () => {
    const a = Array.from({ length: 10 }, (_, i) => `A${i}`).join(",");
    const b = Array.from({ length: 10 }, (_, i) => `B${i}`).join(",");
    const res = buildVariantMatrix([createMatrixOption("A", a), createMatrixOption("B", b)], [], { price: "10", cost: "5", costIsFree: false });
    expect(res.rows).toHaveLength(MAX_MATRIX_VARIANTS);
    expect(res.truncated).toBe(true);
  });

  it("validates matrix rows strictly (MAX_PRICE, stock integer, service 0) and omits stale cost_is_free", () => {
    const msgs = { needOption: "need", invalidPrice: "price", priceTooHigh: "max", costRequired: "cost", costFreeTickRequired: "free", invalidStock: "stock" };
    const options = [createMatrixOption("Ölçü", "30 sm, 50 sm")];
    const { rows } = buildVariantMatrix(options, [], { price: "25", cost: "10", costIsFree: false });
    expect(validateVariantMatrix(options, rows, msgs, 9999999)).toBeNull();
    expect(validateVariantMatrix(options, [{ ...rows[0]!, price: "0" }], msgs, 9999999)).toBe("price");
    expect(validateVariantMatrix(options, [{ ...rows[0]!, price: "10000000" }], msgs, 9999999)).toBe("max");
    expect(validateVariantMatrix(options, [{ ...rows[0]!, stock: "-1" }], msgs, 9999999)).toBe("stock");
    expect(validateVariantMatrix(options, [{ ...rows[0]!, stock: "1.5" }], msgs, 9999999)).toBe("stock");
    expect(validateVariantMatrix(options, [{ ...rows[0]!, cost: "0", costIsFree: false }], msgs, 9999999)).toBe("free");
    expect(validateVariantMatrix(options, [{ ...rows[0]!, cost: "0", costIsFree: true }], msgs, 9999999)).toBeNull();
    expect(validateVariantMatrix(options, [{ ...rows[0]!, price: "0", cost: "0", trackStock: false }], msgs, 9999999)).toBeNull();

    // L-3: stale cost_is_free omitted when cost > 0
    const payload = toMatrixApiPayload(options, [{ ...rows[0]!, cost: "15", costIsFree: true }, rows[1]!]);
    expect(payload.variants[0]).not.toHaveProperty("cost_is_free");
    expect(payload).toMatchObject({
      option_types: [{ name: "Ölçü", values: ["30 sm", "50 sm"] }],
      variants: [
        { option_values: ["30 sm"], sku: null, barcode: null, price: 25, cost_price: 15, stock: 0, track_stock: true },
        { option_values: ["50 sm"], sku: null, barcode: null, price: 25, cost_price: 10, stock: 0, track_stock: true },
      ],
    });
  });
});
