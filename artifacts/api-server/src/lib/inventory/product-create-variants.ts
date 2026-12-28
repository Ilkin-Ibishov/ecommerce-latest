/**
 * Pre-validation of option types + matrix variants for `POST /admin/products` (#754). The writes happen in one
 * transaction in the database function admin_create_product_with_variants (#785).
 */
import { detectBarcodeSource } from "../barcode-lookup";
import { foldOptionLabel, normalizeOptionLabels } from "./variant-options";

export interface MatrixOptionInput { name: string; values?: string[] }
export interface MatrixVariantInput {
  option_values?: string[]; sku?: string | null; barcode?: string | null;
  price: number; cost_price: number; cost_is_free?: boolean;
  stock?: number; unit_of_measure?: string; track_stock?: boolean;
}
export interface MatrixValidationError { ok: false; status: 400 | 409; code: string; message: string }

/** Pure pre-validation of `option_types` + `variants` before writing the product row. */
export function validateMatrixPayload(
  optionTypes: ReadonlyArray<MatrixOptionInput>,
  variants: ReadonlyArray<MatrixVariantInput>,
): { ok: true; optionTypes: Array<{ name: string; values: string[] }> } | MatrixValidationError {
  if (variants.length === 0) return { ok: true, optionTypes: [] };
  if (optionTypes.length === 0) {
    return { ok: false, status: 400, code: "options_required", message: "Option types are required when creating multiple variants." };
  }

  const normalizedTypes: Array<{ name: string; values: string[] }> = [];
  const seenTypeNames = new Set<string>();
  const valueSets: Set<string>[] = [];

  for (const raw of optionTypes) {
    const name = raw.name.trim();
    if (!name) return { ok: false, status: 400, code: "option_name_required", message: "Option name is required." };
    const nameKey = foldOptionLabel(name);
    if (seenTypeNames.has(nameKey)) {
      return { ok: false, status: 400, code: "duplicate_option_type", message: `Duplicate option name: ${name}` };
    }
    seenTypeNames.add(nameKey);
    const values = normalizeOptionLabels(raw.values ?? []);
    if (values.length === 0) {
      return { ok: false, status: 400, code: "option_values_required", message: `Option "${name}" needs at least one value.` };
    }
    normalizedTypes.push({ name, values });
    valueSets.push(new Set(values.map(foldOptionLabel)));
  }

  const seenCombos = new Set<string>();
  const seenSkus = new Set<string>();
  const seenBarcodes = new Set<string>();

  for (const [idx, v] of variants.entries()) {
    const rowValues = (v.option_values ?? []).map((x) => x.trim());
    if (rowValues.length !== normalizedTypes.length || rowValues.some((x) => !x)) {
      return { ok: false, status: 400, code: "option_values_mismatch", message: `Variant row ${idx + 1} must select a value for every option.` };
    }
    for (let i = 0; i < normalizedTypes.length; i++) {
      if (!valueSets[i]!.has(foldOptionLabel(rowValues[i]!))) {
        return { ok: false, status: 400, code: "invalid_option_value", message: `Variant row ${idx + 1} has an unknown value for "${normalizedTypes[i]!.name}".` };
      }
    }
    const comboKey = JSON.stringify(rowValues.map(foldOptionLabel));
    if (seenCombos.has(comboKey)) {
      return { ok: false, status: 409, code: "variant_option_combo_exists", message: `Duplicate option combination on variant row ${idx + 1}.` };
    }
    seenCombos.add(comboKey);

    const tracked = v.track_stock !== false;
    const stock = Number(v.stock ?? 0);
    if (!tracked && stock > 0) {
      return { ok: false, status: 400, code: "non_tracked_stock", message: `Variant row ${idx + 1} does not track stock, so opening stock must be 0.` };
    }
    if (!Number.isFinite(stock) || stock < 0 || !Number.isInteger(stock)) {
      return { ok: false, status: 400, code: "invalid_stock", message: `Variant row ${idx + 1} needs a non-negative whole stock quantity.` };
    }
    if (!Number.isFinite(v.price) || v.price < 0 || (tracked && v.price <= 0)) {
      return { ok: false, status: 400, code: "invalid_price", message: `Variant row ${idx + 1} must have a price greater than 0.` };
    }
    if (!Number.isFinite(v.cost_price) || v.cost_price < 0) {
      return { ok: false, status: 400, code: "cost_required", message: `Variant row ${idx + 1} needs a valid cost price.` };
    }
    if (v.cost_price === 0 && tracked && v.cost_is_free !== true) {
      return { ok: false, status: 400, code: "cost_free_tick_required", message: `Variant row ${idx + 1} with cost 0 needs the free tick.` };
    }

    const sku = v.sku?.trim();
    if (sku) {
      const k = sku.toLowerCase();
      if (seenSkus.has(k)) return { ok: false, status: 409, code: "duplicate_sku", message: `Duplicate SKU: ${sku}` };
      seenSkus.add(k);
    }
    const barcode = v.barcode?.trim();
    if (barcode) {
      if (seenBarcodes.has(barcode)) return { ok: false, status: 409, code: "duplicate_barcode", message: `Duplicate barcode: ${barcode}` };
      seenBarcodes.add(barcode);
    }
  }

  return { ok: true, optionTypes: normalizedTypes };
}

/** One matrix row as admin_create_product_with_variants takes it (#785): trimmed, defaulted, option values as indexes. */
export interface MatrixRpcVariant {
  sku: string | null; barcode: string | null; barcode_source: "internal" | "manufacturer" | null;
  price: number; cost_price: number; cost_is_free: boolean; stock: number;
  unit_of_measure: string; track_stock: boolean; option_value_indexes: number[];
}

/** Maps validated rows to the RPC's shape; each option value becomes its index in the validated option type. */
export function toMatrixRpcVariants(
  optionTypes: ReadonlyArray<{ name: string; values: string[] }>,
  variants: ReadonlyArray<MatrixVariantInput>,
): MatrixRpcVariant[] {
  const folded = optionTypes.map((ot) => ot.values.map(foldOptionLabel));
  return variants.map((v) => {
    const barcode = v.barcode?.trim() || null;
    return {
      sku: v.sku?.trim() || null,
      barcode,
      barcode_source: barcode ? detectBarcodeSource(barcode) : null,
      price: v.price,
      cost_price: v.cost_price,
      cost_is_free: v.cost_price === 0 && v.cost_is_free === true,
      stock: Number(v.stock ?? 0),
      unit_of_measure: v.unit_of_measure?.trim() || "pcs",
      track_stock: v.track_stock !== false,
      option_value_indexes: (v.option_values ?? []).map((val, i) => folded[i]!.indexOf(foldOptionLabel(val))),
    };
  });
}
