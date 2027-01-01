import { defaultTranslations } from "./constants";
import type { ProductFormState } from "./useProductFormState";

/** Baseline of an untouched new-product form. */
export function emptyFormSnapshot(): string {
  return JSON.stringify({
    sku: "",
    barcode: "",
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
    translations: defaultTranslations,
    images: [],
    categoryIds: [],
    specs: [],
    matrixEnabled: false,
    matrixOptions: [],
    matrixRows: [],
  });
}

export function formSnapshot(form: ProductFormState, productId: string | undefined): string {
  const {
    sku, barcode, slug, priceInput, originalPriceInput, brand, stock, costInput, costIsFree, sortOrder,
    isFeatured, isOnSale, isDeal, translations, images, categoryIds, specs, matrixEnabled, matrixOptions, matrixRows,
  } = form;
  return JSON.stringify({
    sku,
    barcode,
    slug,
    priceInput,
    originalPriceInput,
    brand,
    stock,
    ...(productId ? {} : { costInput, costIsFree }),
    sortOrder,
    isFeatured,
    isOnSale,
    isDeal,
    translations,
    images,
    categoryIds,
    specs,
    ...(productId ? {} : {
      matrixEnabled,
      matrixOptions: matrixOptions.map(({ name, rawValues }) => ({ name, rawValues })),
      matrixRows,
    }),
  });
}
