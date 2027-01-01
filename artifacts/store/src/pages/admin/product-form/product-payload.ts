import { toMatrixApiPayload } from "./variant-matrix";
import type { ProductFormState } from "./useProductFormState";

export function buildProductBody(
  form: ProductFormState,
  { productId, useMatrix, trimmedSlug, parsedPrice, parsedOrig, parsedCost }: {
    productId: string | undefined;
    useMatrix: boolean;
    trimmedSlug: string;
    parsedPrice: number;
    parsedOrig: number | null;
    parsedCost: number;
  },
): Record<string, unknown> {
  const {
    matrixOptions, matrixRows, sku, barcode, initialBarcode, barcodeSource, sortOrder, isFeatured, isOnSale, isDeal,
    brand, translations, stock, images, costIsFree, categoryIds, specs,
  } = form;
  const matrixPayload = useMatrix ? toMatrixApiPayload(matrixOptions, matrixRows) : null;
  const firstMatrixVar = matrixPayload?.variants[0] ?? null;
  return {
    sku: (firstMatrixVar ? firstMatrixVar.sku : sku.trim()) || null,
    ...(!productId || barcode !== initialBarcode
      ? { barcode: (firstMatrixVar ? firstMatrixVar.barcode : barcode.trim()) || null, barcode_source: barcodeSource }
      : {}),
    slug: trimmedSlug,
    price: firstMatrixVar ? firstMatrixVar.price : parsedPrice,
    sort_order: sortOrder,
    is_featured: isFeatured, is_on_sale: isOnSale, is_deal_of_day: isDeal,
    brand: brand.trim() || null,
    original_price: parsedOrig,
    translations: translations.filter((tr) => tr.title.trim()),
    ...(!productId
      ? {
          stock: firstMatrixVar ? firstMatrixVar.stock : stock,
          images,
          cost_price: firstMatrixVar ? firstMatrixVar.cost_price : parsedCost,
          ...((firstMatrixVar ? firstMatrixVar.cost_is_free : costIsFree) ? { cost_is_free: true } : {}),
          ...(matrixPayload ? matrixPayload : {}),
        }
      : {}),
    category_ids: categoryIds,
    specs: specs.filter((s) => s.key.trim() && s.value.trim()).map((s, i) => ({
      spec_key: s.key.trim(), spec_value: s.value.trim(), sort_order: i,
    })),
  };
}
