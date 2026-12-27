/**
 * Helpers for product option types, values, and variant option combinations (#754).
 * Uses the store-scoped `req.admin` client so every check stays inside the tenant boundary.
 */
type Admin = NonNullable<Express.Request["admin"]>;

export interface OptionTypeDto {
  id: string;
  name: string;
  sort_order: number;
  values: Array<{ id: string; value: string; sort_order: number }>;
}

export interface VariantOptionDto {
  option_type_id: string;
  option_type_name: string;
  option_value_id: string;
  value: string;
}

export type OptionValidationResult =
  | { ok: true; valueIds: string[] }
  | { ok: false; status: 400 | 409 | 500; code: string; message: string; cause?: unknown };

/** Locale-aware case-folding key for option names and values. */
export const foldOptionLabel = (s: string): string => s.trim().toLocaleLowerCase("az");

/** Canonical collision-free, order-insensitive key for a set of option value ids. */
export function optionComboKey(valueIds: ReadonlyArray<string>): string {
  return JSON.stringify([...new Set(valueIds)].sort());
}

/** Deduplicates trimmed non-empty strings case-insensitively while preserving order. */
export function normalizeOptionLabels(raw: ReadonlyArray<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = foldOptionLabel(trimmed);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

/** Pure rule check: at most one value per option type and no duplicate combo among sibling variants. */
export function checkVariantOptionRules(
  selectedValues: ReadonlyArray<{ id: string; option_type_id: string }>,
  siblingCombos: ReadonlyArray<{ variant_id: string; option_value_ids: ReadonlyArray<string> }>,
  excludeVariantId?: string,
): OptionValidationResult {
  const seenTypes = new Set<string>();
  for (const row of selectedValues) {
    if (seenTypes.has(row.option_type_id)) {
      return { ok: false, status: 400, code: "duplicate_option_type", message: "A variant can select only one value per option type." };
    }
    seenTypes.add(row.option_type_id);
  }
  const valueIds = selectedValues.map((v) => v.id);
  if (valueIds.length > 0) {
    const candidateKey = optionComboKey(valueIds);
    for (const sib of siblingCombos) {
      if (excludeVariantId && sib.variant_id === excludeVariantId) continue;
      if (sib.option_value_ids.length === 0) continue;
      if (optionComboKey(sib.option_value_ids) === candidateKey) {
        return { ok: false, status: 409, code: "variant_option_combo_exists", message: "Another variant already uses this option combination." };
      }
    }
  }
  return { ok: true, valueIds };
}

/** Fetches all option types and values belonging to a product, ordered for display. */
export async function loadProductOptionTypes(
  admin: Admin,
  productId: string,
): Promise<{ optionTypes: OptionTypeDto[]; error?: unknown }> {
  const { data, error } = await admin
    .from("product_option_types")
    .select("id, name, sort_order, product_option_values(id, value, sort_order)")
    .eq("product_id", productId)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (error) return { optionTypes: [], error };
  const optionTypes: OptionTypeDto[] = (data ?? []).map((t) => {
    const vals = Array.isArray(t.product_option_values) ? t.product_option_values : [];
    const sorted = [...vals]
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.value.localeCompare(b.value))
      .map((v) => ({ id: v.id, value: v.value, sort_order: v.sort_order ?? 0 }));
    return { id: t.id, name: t.name, sort_order: t.sort_order ?? 0, values: sorted };
  });
  return { optionTypes };
}

/** Maps a variant's `variant_option_values` join rows into sorted display DTOs. */
export function mapVariantOptions(
  rows: unknown,
  optionTypesById: ReadonlyMap<string, { name: string; sort_order: number }>,
): VariantOptionDto[] {
  if (!Array.isArray(rows)) return [];
  const mapped: Array<VariantOptionDto & { _order: number }> = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const ov = (raw as { product_option_values?: { id?: string; value?: string; option_type_id?: string } | null }).product_option_values;
    if (!ov?.id || !ov.option_type_id || typeof ov.value !== "string") continue;
    const ot = optionTypesById.get(ov.option_type_id);
    if (!ot) continue;
    mapped.push({ option_type_id: ov.option_type_id, option_type_name: ot.name, option_value_id: ov.id, value: ov.value, _order: ot.sort_order });
  }
  return mapped
    .sort((a, b) => a._order - b._order || a.option_type_name.localeCompare(b.option_type_name))
    .map(({ _order: _unused, ...rest }) => rest);
}

/** Validates that `optionValueIds` belong to `productId`, do not repeat an option type, and are unique among siblings. */
export async function validateOptionValueIds(
  admin: Admin,
  productId: string,
  rawIds: ReadonlyArray<string>,
  excludeVariantId?: string,
): Promise<OptionValidationResult> {
  const uniqueIds = [...new Set(rawIds)];
  if (uniqueIds.length === 0) return { ok: true, valueIds: [] };

  const { data: values, error: valErr } = await admin
    .from("product_option_values")
    .select("id, option_type_id, product_option_types(id, product_id)")
    .in("id", uniqueIds);
  if (valErr) return { ok: false, status: 500, code: "db_error", message: "Failed to verify options", cause: valErr };

  const rows = (values ?? []) as Array<{
    id: string;
    option_type_id: string;
    product_option_types?: { id: string; product_id: string } | Array<{ id: string; product_id: string }> | null;
  }>;
  if (rows.length !== uniqueIds.length) {
    return { ok: false, status: 400, code: "invalid_option_value", message: "One or more option values were not found." };
  }
  for (const row of rows) {
    const ot = Array.isArray(row.product_option_types) ? row.product_option_types[0] : row.product_option_types;
    if (!ot || ot.product_id !== productId) {
      return { ok: false, status: 400, code: "option_wrong_product", message: "Option value does not belong to this product." };
    }
  }

  const { data: variants, error: varErr } = await admin
    .from("product_variants")
    .select("id, variant_option_values(option_value_id)")
    .eq("product_id", productId);
  if (varErr) return { ok: false, status: 500, code: "db_error", message: "Failed to verify sibling variants", cause: varErr };

  const siblingCombos = (variants ?? []).map((v) => ({
    variant_id: v.id,
    option_value_ids: Array.isArray(v.variant_option_values)
      ? v.variant_option_values.map((vo: { option_value_id: string }) => vo.option_value_id)
      : [],
  }));
  return checkVariantOptionRules(rows, siblingCombos, excludeVariantId);
}

/** Diffs and updates `variant_option_values` (insert added before removing stale so a failed write never clears all options). */
export async function replaceVariantOptionValues(
  admin: Admin,
  variantId: string,
  nextIds: ReadonlyArray<string>,
  previousIds: ReadonlyArray<string>,
): Promise<{ error?: unknown }> {
  const prevSet = new Set(previousIds);
  const nextSet = new Set(nextIds);
  const toAdd = [...nextSet].filter((id) => !prevSet.has(id));
  const toRemove = [...prevSet].filter((id) => !nextSet.has(id));

  if (toAdd.length > 0) {
    const { error: insErr } = await admin.from("variant_option_values").insert(toAdd.map((option_value_id) => ({ variant_id: variantId, option_value_id })));
    if (insErr) return { error: insErr };
  }
  if (toRemove.length > 0) {
    const { error: delErr } = await admin.from("variant_option_values").delete().eq("variant_id", variantId).in("option_value_id", toRemove);
    if (delErr) return { error: delErr };
  }
  return {};
}
