/**
 * Pre-validation and creation of option types + matrix variants during `POST /admin/products` (#754).
 * Uses `setOpeningCost` and `stock_movements` so every inventory invariant holds.
 */
import { detectBarcodeSource } from "../barcode-lookup";
import { setOpeningCost } from "./variant-cost";
import { foldOptionLabel, normalizeOptionLabels } from "./variant-options";

type Admin = NonNullable<Express.Request["admin"]>;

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

/** Inserts option types, values, extra variants, opening costs, then opening stock movements last. */
export async function applyProductMatrixVariants(
  admin: Admin,
  productId: string,
  optionTypes: ReadonlyArray<{ name: string; values: string[] }>,
  variants: ReadonlyArray<MatrixVariantInput>,
  actorId: string,
): Promise<{ ok: true } | { ok: false; error: unknown; canCleanupProduct: boolean }> {
  const { data: defaultVar, error: defErr } = await admin
    .from("product_variants").select("id").eq("product_id", productId).eq("is_default", true).single();
  if (defErr || !defaultVar) return { ok: false, error: defErr ?? new Error("Default variant missing"), canCleanupProduct: true };

  const valueIdMaps: Array<Map<string, string>> = [];
  for (const [idx, ot] of optionTypes.entries()) {
    const { data: typeRow, error: tErr } = await admin
      .from("product_option_types").insert({ product_id: productId, name: ot.name, sort_order: idx })
      .select("id").single();
    if (tErr || !typeRow) return { ok: false, error: tErr, canCleanupProduct: true };

    const { data: valRows, error: vErr } = await admin
      .from("product_option_values")
      .insert(ot.values.map((value, vIdx) => ({ option_type_id: typeRow.id, value, sort_order: vIdx })))
      .select("id, value");
    if (vErr || !valRows) return { ok: false, error: vErr, canCleanupProduct: true };

    valueIdMaps.push(new Map(valRows.map((r) => [foldOptionLabel(r.value), r.id])));
  }

  const createdVariantIds: Array<{ id: string; stock: number; tracked: boolean }> = [];
  const attachIds = (v: MatrixVariantInput) =>
    (v.option_values ?? []).map((val, i) => valueIdMaps[i]!.get(foldOptionLabel(val))!).filter(Boolean);

  const firstIds = attachIds(variants[0]!);
  if (firstIds.length > 0) {
    const { error: firstOptErr } = await admin
      .from("variant_option_values").insert(firstIds.map((option_value_id) => ({ variant_id: defaultVar.id, option_value_id })));
    if (firstOptErr) return { ok: false, error: firstOptErr, canCleanupProduct: true };
  }
  createdVariantIds.push({ id: defaultVar.id, stock: Number(variants[0]!.stock ?? 0), tracked: variants[0]!.track_stock !== false });

  for (let i = 1; i < variants.length; i++) {
    const v = variants[i]!;
    const sku = v.sku?.trim() || null;
    const barcode = v.barcode?.trim() || null;
    const uom = v.unit_of_measure?.trim() || "pcs";
    const tracked = v.track_stock !== false;
    const { data: inserted, error: varErr } = await admin
      .from("product_variants")
      .insert({ product_id: productId, sku, price: v.price, on_hand: 0, unit_of_measure: uom, track_stock: tracked, is_default: false, sort_order: i })
      .select("id").single();
    if (varErr || !inserted) return { ok: false, error: varErr, canCleanupProduct: true };

    if (barcode) {
      const { error: bcErr } = await admin.from("variant_barcodes").insert({
        variant_id: inserted.id, barcode, source: detectBarcodeSource(barcode), is_primary: true, pack_quantity: 1, pack_unit: uom,
      });
      if (bcErr) return { ok: false, error: bcErr, canCleanupProduct: true };
    }
    const optIds = attachIds(v);
    if (optIds.length > 0) {
      const { error: optErr } = await admin
        .from("variant_option_values").insert(optIds.map((option_value_id) => ({ variant_id: inserted.id, option_value_id })));
      if (optErr) return { ok: false, error: optErr, canCleanupProduct: true };
    }
    const { error: costErr } = await setOpeningCost(admin, inserted.id, v.cost_price, v.cost_price === 0 && v.cost_is_free === true);
    if (costErr) return { ok: false, error: costErr, canCleanupProduct: true };

    createdVariantIds.push({ id: inserted.id, stock: Number(v.stock ?? 0), tracked });
  }

  for (const row of createdVariantIds) {
    if (row.tracked && row.stock > 0) {
      const { error: moveErr } = await admin.from("stock_movements").insert({
        variant_id: row.id, quantity_delta: row.stock, reason: "opening_balance",
        reference_type: "manual", actor_id: actorId, note: "Initial product creation opening balance",
      });
      if (moveErr) return { ok: false, error: moveErr, canCleanupProduct: false };
    }
  }
  return { ok: true };
}
