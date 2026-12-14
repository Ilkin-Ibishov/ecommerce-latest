/**
 * Pure helpers for the product import (#257): row normalisation, validation and the
 * create/update/unchanged decision. No database access here, so it is unit-testable.
 */
import { categoryCellKey, categoryKey, categoryPath } from "./import-category-cell";

export const MAX_IMPORT_ROWS = 200;

export type RawRow = Record<string, unknown>;

export interface ImportRow {
  sku: string;
  name?: string;
  price?: number;
  compareAtPrice?: number | null;
  cost?: number;
  /** The "pulsuz" tick: required for cost 0 on a stock-tracked item (S3). */
  costIsFree?: boolean;
  stock?: number;
  trackStock?: boolean;
  /** At most one category (S12b): "Main" or "Main > Sub". */
  categories: string[];
  /** Further categories of the cell, dropped with a warning (design note §2 rule 12). */
  extraCategories?: string[];
  /** Rows sharing a handle are variants of one product; the first row carries the product fields. */
  handle?: string;
  options: Array<{ name: string; value: string }>;
  brand?: string | null;
  imageUrls?: string[];
  titles: Partial<Record<Lang, string>>;
  descriptions: Partial<Record<Lang, string>>;
}

export type Lang = "az" | "ru" | "en";
export interface RowIssue { code: string; message: string }

const AZ_MAP: Record<string, string> = { "ə": "e", "ı": "i", "ö": "o", "ü": "u", "ş": "s", "ç": "c", "ğ": "g" };

export function slugify(input: string): string {
  const mapped = input.toLowerCase().replace(/[əıöüşçğ]/g, (c) => AZ_MAP[c] ?? c);
  return mapped.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** "12,50", "1 200.5" and 12 all become numbers; "" and null become undefined; junk becomes NaN. */
export function parseNumber(v: unknown): number | undefined {
  if (v === null || v === undefined) return undefined;
  if (typeof v === "number") return v;
  const s = String(v).trim().replace(/\s/g, "");
  if (s === "") return undefined;
  const normalised = /,\d{1,2}$/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  return /^-?\d+(\.\d+)?$/.test(normalised) ? Number(normalised) : Number.NaN;
}

export function parseBool(v: unknown): boolean | undefined {
  if (typeof v === "boolean") return v;
  const s = String(v ?? "").trim().toLowerCase();
  if (["true", "1", "yes", "bəli", "beli", "да"].includes(s)) return true;
  if (["false", "0", "no", "xeyr", "нет"].includes(s)) return false;
  return undefined;
}

function text(v: unknown, max: number): string | undefined {
  if (v === null || v === undefined) return undefined;
  const s = String(v).trim();
  return s === "" ? undefined : s.slice(0, max);
}

export function normalizeRow(raw: RawRow): { row?: ImportRow; errors: RowIssue[] } {
  const errors: RowIssue[] = [];
  const bad = (code: string, message: string) => errors.push({ code, message });
  const sku = text(raw.sku, 100);
  if (!sku) bad("sku_required", "sku is required");

  const num = (key: string, label: string, opts: { min: number; max: number; int?: boolean }): number | undefined => {
    const n = parseNumber(raw[key]);
    if (n === undefined) return undefined;
    if (!Number.isFinite(n) || n < opts.min || n > opts.max || (opts.int && !Number.isInteger(n))) {
      bad(`${key}_invalid`, `${label} is not a valid number`);
      return undefined;
    }
    return n;
  };
  const price = num("price", "price", { min: 0.01, max: 9999999 });
  const compare = num("compare_at_price", "compare_at_price", { min: 0.01, max: 9999999 });
  const cost = num("cost", "cost", { min: 0, max: 9999999 });
  const stock = num("stock", "stock", { min: 0, max: 999999, int: true });
  if (price !== undefined && compare !== undefined && compare <= price) {
    bad("compare_at_price_invalid", "compare_at_price must be greater than price");
  }
  const trackRaw = raw.track_stock;
  const trackStock = parseBool(trackRaw);
  if (text(trackRaw, 10) !== undefined && trackStock === undefined) bad("track_stock_invalid", "track_stock must be true or false");
  const freeRaw = raw.cost_free;
  const costIsFree = parseBool(freeRaw);
  if (text(freeRaw, 10) !== undefined && costIsFree === undefined) bad("cost_free_invalid", "cost_free must be true or false");

  const titles: ImportRow["titles"] = {};
  const descriptions: ImportRow["descriptions"] = {};
  for (const [lang, nameKey, descKey] of [["az", "name", "description"], ["ru", "name_ru", "description_ru"], ["en", "name_en", "description_en"]] as const) {
    const t = text(raw[nameKey], 200);
    const d = text(raw[descKey], 5000);
    if (t) titles[lang] = t;
    if (d) descriptions[lang] = d;
  }
  const cell = (text(raw.category, 1000) ?? "").split("|").map((c) => c.trim()).filter(Boolean);
  const categories = cell.slice(0, 1);
  const extraCategories = cell.slice(1);
  if (categories[0] && !categoryPath(categories[0])) bad("category_invalid", "category is a name or \"Main > Sub\", two levels at most");
  const urls = (text(raw.image_urls, 4000) ?? "").split(/[\s|]+/).filter(Boolean);
  if (urls.some((u) => !/^https?:\/\//i.test(u))) bad("image_urls_invalid", "image_urls must be http(s) URLs separated by | or spaces");
  if (new Set(urls).size !== urls.length) bad("image_urls_invalid", "image_urls contains duplicates");

  const handle = text(raw.handle, 200);
  const options: ImportRow["options"] = [];
  for (const n of [1, 2, 3]) {
    const name = text(raw[`option${n}_name`], 50);
    const value = text(raw[`option${n}_value`], 100);
    if (value?.toLowerCase() === "default title") continue; // Shopify's placeholder for a product without options
    if (name && value) options.push({ name, value });
    else if (name || value) bad("option_invalid", `option${n}_name and option${n}_value must both be filled`);
  }
  if (!handle && options.length > 0) bad("handle_required", "options need a handle that groups the variants");

  if (errors.length > 0 || !sku) return { errors };
  return {
    errors,
    row: {
      sku, name: titles.az, price, compareAtPrice: compare ?? null, cost, costIsFree, stock, trackStock,
      categories, ...(extraCategories.length ? { extraCategories } : {}), handle: options.length ? handle : undefined, options, brand: text(raw.brand, 100) ?? null, imageUrls: urls.length ? urls : undefined, titles, descriptions,
    },
  };
}

export interface ExistingProduct {
  productId: string;
  variantId: string;
  slug: string;
  price: number;
  originalPrice: number | null;
  brand: string | null;
  onHand: number;
  trackStock: boolean;
  /** Null when the variant has no cost: no cost row, or 0 without the "pulsuz" tick (#321). */
  cost: number | null;
  isFeatured: boolean;
  isOnSale: boolean;
  isDealOfDay: boolean;
  sortOrder: number;
  titles: Partial<Record<Lang, string>>;
  descriptions: Partial<Record<Lang, string>>;
  /** Category titles (lower-cased, all languages) the product belongs to. */
  categoryKeys: string[];
  imageUrls: string[];
}

export { categoryKey, categoryPath, categoryCellKey };

export type RowAction = "create" | "update" | "unchanged";

/** A new product or variant needs its opening cost (rules §2): no cost is refused, 0 needs cost_free. */
function openingCostIssues(row: ImportRow): RowIssue[] {
  if (row.cost === undefined) return [{ code: "cost_required", message: "cost is required for a new item" }];
  if (row.cost === 0 && (row.trackStock ?? true) && row.costIsFree !== true) {
    return [{ code: "cost_free_tick_required", message: "cost 0 needs cost_free = true" }];
  }
  return [];
}

/** #321, rules §3: stock added to an item that has no cost (cost null) needs the cost in the same row. */
function stockNeedsCost(row: ImportRow, onHand: number, trackStock: boolean, cost: number | null): RowIssue[] {
  if (row.stock === undefined || !trackStock || row.stock <= onHand || cost !== null || row.cost !== undefined) return [];
  return [{ code: "cost_required", message: "cost is required to add stock to an item that has no cost" }];
}

export function decideAction(row: ImportRow, existing: ExistingProduct | undefined): { action: RowAction; errors: RowIssue[] } {
  if (!existing) {
    const errors: RowIssue[] = [];
    if (!row.name) errors.push({ code: "name_required", message: "name is required for a new product" });
    if (row.price === undefined) errors.push({ code: "price_required", message: "price is required for a new product" });
    if (row.categories.length === 0) errors.push({ code: "category_required", message: "category is required for a new product" });
    errors.push(...openingCostIssues(row));
    return { action: "create", errors };
  }
  const changed =
    (row.price !== undefined && row.price !== existing.price) ||
    (row.compareAtPrice !== null && row.compareAtPrice !== undefined && row.compareAtPrice !== existing.originalPrice) ||
    (row.cost !== undefined && row.cost !== (existing.cost ?? 0)) ||
    (row.brand != null && row.brand !== existing.brand) ||
    (row.stock !== undefined && existing.trackStock && row.stock !== existing.onHand) ||
    (row.categories.length > 0 && !row.categories.every((c) => existing.categoryKeys.includes(categoryCellKey(c)))) ||
    (row.imageUrls !== undefined && row.imageUrls.join("|") !== existing.imageUrls.join("|")) ||
    (Object.entries(row.titles) as [Lang, string][]).some(([l, t]) => existing.titles[l] !== t) ||
    (Object.entries(row.descriptions) as [Lang, string][]).some(([l, d]) => existing.descriptions[l] !== d);
  return { action: changed ? "update" : "unchanged", errors: stockNeedsCost(row, existing.onHand, existing.trackStock, existing.cost) };
}

/** Slug for a new product: first free candidate, never one already taken in the store or earlier in the file. */
export function pickSlug(name: string, sku: string, taken: Set<string>): string | null {
  const base = slugify(name) || slugify(sku);
  if (!base) return null;
  const candidates = [base, `${base}-${slugify(sku)}`, ...[2, 3, 4, 5].map((n) => `${base}-${n}`)];
  return candidates.find((c) => c && !taken.has(c)) ?? null;
}

/** Checks one handle group: same option names everywhere, no repeated combination. Returns an issue per offending row index. */
export function validateGroup(rows: ImportRow[]): Map<number, RowIssue> {
  const issues = new Map<number, RowIssue>();
  const names = rows[0].options.map((o) => o.name.toLowerCase()).join("|");
  const combos = new Set<string>();
  rows.forEach((r, i) => {
    if (r.options.map((o) => o.name.toLowerCase()).join("|") !== names) {
      issues.set(i, { code: "option_names_mismatch", message: "every row of a handle must use the same option names in the same order" });
      return;
    }
    const combo = r.options.map((o) => o.value.toLowerCase()).join("|");
    if (combos.has(combo)) issues.set(i, { code: "duplicate_option_combo", message: "this option combination appears more than once for the handle" });
    combos.add(combo);
  });
  return issues;
}

export interface ExistingVariant {
  variantId: string;
  productId: string;
  price: number;
  onHand: number;
  trackStock: boolean;
  cost: number | null;
}

export function decideVariantAction(row: ImportRow, ex: ExistingVariant | undefined): { action: RowAction; errors: RowIssue[] } {
  if (!ex) {
    const errors: RowIssue[] = [];
    if (row.price === undefined) errors.push({ code: "price_required", message: "price is required for a new variant" });
    errors.push(...openingCostIssues(row));
    return { action: "create", errors };
  }
  const changed =
    (row.price !== undefined && row.price !== ex.price) ||
    (row.cost !== undefined && row.cost !== (ex.cost ?? 0)) ||
    (row.stock !== undefined && ex.trackStock && row.stock !== ex.onHand);
  return { action: changed ? "update" : "unchanged", errors: stockNeedsCost(row, ex.onHand, ex.trackStock, ex.cost) };
}
