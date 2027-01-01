import { defaultTranslations, type ImageItem, type SpecRow } from "./constants";
import { createMatrixOption, type MatrixOptionDraft, type MatrixRowDraft } from "./variant-matrix";

export interface ProductTranslationRow {
  lang_code: string;
  title: string;
  description: string;
}

export interface ProductDraft {
  sku: string;
  barcode?: string;
  barcodeSource?: "manufacturer" | "internal";
  slug: string;
  priceInput: string;
  originalPriceInput: string;
  brand: string;
  stock: number;
  costInput: string;
  costIsFree: boolean;
  sortOrder: number;
  isFeatured: boolean;
  isOnSale: boolean;
  isDeal: boolean;
  translations: ProductTranslationRow[];
  images: ImageItem[];
  categoryIds: string[];
  specs: SpecRow[];
  matrixEnabled?: boolean;
  matrixOptions?: MatrixOptionDraft[];
  matrixRows?: MatrixRowDraft[];
}

export function emptyProductDraft(): ProductDraft {
  return {
    sku: "",
    slug: "",
    priceInput: "",
    originalPriceInput: "",
    brand: "",
    stock: 0,
    costInput: "",
    costIsFree: false,
    sortOrder: 0,
    isFeatured: false,
    isOnSale: false,
    isDeal: false,
    translations: defaultTranslations.map((t) => ({ ...t })),
    images: [],
    categoryIds: [],
    specs: [],
    matrixEnabled: false,
    matrixOptions: [createMatrixOption()],
    matrixRows: [],
  };
}

/** Storage key scoped to both store and signed-in user so drafts are never shared. */
export function draftStorageKey(storeId: string, userId: string): string {
  return `product-draft:${storeId}:${userId}`;
}

export function hasDraftContent(draft: ProductDraft): boolean {
  if (
    draft.sku.trim() ||
    (draft.barcode ?? "").trim() ||
    draft.slug.trim() ||
    draft.priceInput.trim() ||
    draft.originalPriceInput.trim() ||
    draft.brand.trim() ||
    draft.costInput.trim() ||
    draft.costIsFree ||
    draft.stock !== 0 ||
    draft.sortOrder !== 0 ||
    draft.isFeatured ||
    draft.isOnSale ||
    draft.isDeal ||
    draft.images.length > 0 ||
    draft.categoryIds.length > 0 ||
    draft.specs.length > 0 ||
    draft.matrixEnabled ||
    (draft.matrixRows?.length ?? 0) > 0
  ) {
    return true;
  }
  return draft.translations.some((tr) => tr.title.trim() || tr.description.trim());
}

function getStorage(storage?: Storage): Storage | null {
  if (storage) return storage;
  try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; }
}

function parseMatrixOptions(raw: unknown): MatrixOptionDraft[] {
  if (!Array.isArray(raw) || raw.length === 0) return [createMatrixOption()];
  return raw
    .filter((o): o is Record<string, unknown> => typeof o === "object" && o !== null)
    .map((o) => ({
      id: typeof o.id === "string" && o.id ? o.id : createMatrixOption().id,
      name: typeof o.name === "string" ? o.name : "",
      rawValues: typeof o.rawValues === "string" ? o.rawValues : "",
    }));
}

function parseMatrixRows(raw: unknown): MatrixRowDraft[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => typeof r === "object" && r !== null && typeof r.key === "string")
    .map((r) => ({
      key: r.key as string,
      optionValues: Array.isArray(r.optionValues) ? r.optionValues.map(String) : [],
      sku: typeof r.sku === "string" ? r.sku : "",
      barcode: typeof r.barcode === "string" ? r.barcode : "",
      price: typeof r.price === "string" ? r.price : "",
      cost: typeof r.cost === "string" ? r.cost : "",
      costIsFree: Boolean(r.costIsFree),
      stock: typeof r.stock === "string" ? r.stock : "0",
      trackStock: r.trackStock !== false,
    }));
}

export function readProductDraft(storeId: string, userId: string, storage?: Storage): ProductDraft | null {
  const s = getStorage(storage);
  if (!s || !storeId || !userId) return null;
  try {
    const raw = s.getItem(draftStorageKey(storeId, userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ProductDraft>;
    if (!parsed || typeof parsed !== "object") return null;
    const base = emptyProductDraft();
    const draft: ProductDraft = {
      sku: typeof parsed.sku === "string" ? parsed.sku : base.sku,
      ...(typeof parsed.barcode === "string" && parsed.barcode ? { barcode: parsed.barcode } : {}),
      ...(parsed.barcodeSource === "internal" ? { barcodeSource: "internal" as const } : {}),
      slug: typeof parsed.slug === "string" ? parsed.slug : base.slug,
      priceInput: typeof parsed.priceInput === "string" ? parsed.priceInput : base.priceInput,
      originalPriceInput: typeof parsed.originalPriceInput === "string" ? parsed.originalPriceInput : base.originalPriceInput,
      brand: typeof parsed.brand === "string" ? parsed.brand : base.brand,
      stock: typeof parsed.stock === "number" && Number.isFinite(parsed.stock) ? parsed.stock : base.stock,
      costInput: typeof parsed.costInput === "string" ? parsed.costInput : base.costInput,
      costIsFree: Boolean(parsed.costIsFree),
      sortOrder: typeof parsed.sortOrder === "number" && Number.isFinite(parsed.sortOrder) ? parsed.sortOrder : base.sortOrder,
      isFeatured: Boolean(parsed.isFeatured),
      isOnSale: Boolean(parsed.isOnSale),
      isDeal: Boolean(parsed.isDeal),
      translations: Array.isArray(parsed.translations) && parsed.translations.length > 0 ? parsed.translations : base.translations,
      images: Array.isArray(parsed.images) ? parsed.images : base.images,
      categoryIds: Array.isArray(parsed.categoryIds) ? parsed.categoryIds : base.categoryIds,
      specs: Array.isArray(parsed.specs) ? parsed.specs : base.specs,
      ...(parsed.matrixEnabled || (Array.isArray(parsed.matrixRows) && parsed.matrixRows.length > 0)
        ? {
            matrixEnabled: Boolean(parsed.matrixEnabled),
            matrixOptions: parseMatrixOptions(parsed.matrixOptions),
            matrixRows: parseMatrixRows(parsed.matrixRows),
          }
        : {}),
    };
    return hasDraftContent(draft) ? draft : null;
  } catch {
    return null;
  }
}

export function writeProductDraft(storeId: string, userId: string, draft: ProductDraft, storage?: Storage): void {
  const s = getStorage(storage);
  if (!s || !storeId || !userId) return;
  try {
    const key = draftStorageKey(storeId, userId);
    if (!hasDraftContent(draft)) { s.removeItem(key); return; }
    s.setItem(key, JSON.stringify(draft));
  } catch {
    // Storage quota full or unavailable — ignore silently.
  }
}

export function clearProductDraft(storeId: string, userId: string, storage?: Storage): void {
  const s = getStorage(storage);
  if (!s || !storeId || !userId) return;
  try { s.removeItem(draftStorageKey(storeId, userId)); } catch { /* ignore */ }
}
