/** Pure helpers for the inline variant matrix on `/admin/products/new` (#754). */

export const MAX_MATRIX_OPTIONS = 3;
export const MAX_MATRIX_VARIANTS = 50;

export interface MatrixOptionDraft {
  name: string;
  rawValues: string;
}

export interface MatrixRowDraft {
  key: string;
  optionValues: string[];
  sku: string;
  barcode: string;
  price: string;
  cost: string;
  costIsFree: boolean;
  stock: string;
}

const fold = (s: string) => s.trim().toLocaleLowerCase("az");

export function parseMatrixOptionValues(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = fold(trimmed);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

export function matrixComboKey(values: ReadonlyArray<string>): string {
  return values.map(fold).join("|");
}

export function buildVariantMatrix(
  options: ReadonlyArray<MatrixOptionDraft>,
  existing: ReadonlyArray<MatrixRowDraft>,
  defaults: { price: string; cost: string; costIsFree: boolean },
): { rows: MatrixRowDraft[]; truncated: boolean } {
  const active = options
    .map((o) => ({ name: o.name.trim(), values: parseMatrixOptionValues(o.rawValues) }))
    .filter((o) => o.name && o.values.length > 0);
  if (active.length === 0) return { rows: [], truncated: false };

  let combos: string[][] = [[]];
  let truncated = false;
  for (const opt of active) {
    const next: string[][] = [];
    for (const prefix of combos) {
      for (const value of opt.values) {
        if (next.length >= MAX_MATRIX_VARIANTS) {
          truncated = true;
          break;
        }
        next.push([...prefix, value]);
      }
      if (truncated) break;
    }
    combos = next;
    if (truncated) break;
  }

  const prevByKey = new Map(existing.map((r) => [r.key, r]));
  const rows = combos.map((optionValues) => {
    const key = matrixComboKey(optionValues);
    const prev = prevByKey.get(key);
    if (prev) return { ...prev, optionValues };
    return {
      key,
      optionValues,
      sku: "",
      barcode: "",
      price: defaults.price,
      cost: defaults.cost,
      costIsFree: defaults.costIsFree,
      stock: "0",
    };
  });
  return { rows, truncated };
}

export function toMatrixApiPayload(
  options: ReadonlyArray<MatrixOptionDraft>,
  rows: ReadonlyArray<MatrixRowDraft>,
) {
  const option_types = options
    .map((o) => ({ name: o.name.trim(), values: parseMatrixOptionValues(o.rawValues) }))
    .filter((o) => o.name && o.values.length > 0);
  const variants = rows.map((r) => ({
    option_values: r.optionValues,
    sku: r.sku.trim() || null,
    barcode: r.barcode.trim() || null,
    price: Number(r.price),
    cost_price: Number(r.cost),
    ...(r.costIsFree ? { cost_is_free: true } : {}),
    stock: Math.max(0, Math.floor(Number(r.stock) || 0)),
    track_stock: true,
  }));
  return { option_types, variants };
}

export function validateVariantMatrix(
  options: ReadonlyArray<MatrixOptionDraft>,
  rows: ReadonlyArray<MatrixRowDraft>,
  messages: {
    needOption: string;
    invalidPrice: string;
    costRequired: string;
    costFreeTickRequired: string;
  },
): string | null {
  const active = options
    .map((o) => ({ name: o.name.trim(), values: parseMatrixOptionValues(o.rawValues) }))
    .filter((o) => o.name && o.values.length > 0);
  if (active.length === 0 || rows.length === 0) return messages.needOption;
  for (const row of rows) {
    const price = Number(row.price.trim());
    if (!row.price.trim() || !Number.isFinite(price) || price <= 0) return messages.invalidPrice;
    const cost = Number(row.cost.trim());
    if (!row.cost.trim() || !Number.isFinite(cost) || cost < 0) return messages.costRequired;
    if (cost === 0 && !row.costIsFree) return messages.costFreeTickRequired;
  }
  return null;
}
