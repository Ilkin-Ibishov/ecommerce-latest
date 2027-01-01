import { useEffect, useRef, useState } from "react";
import {
  clearProductDraft,
  draftStorageKey,
  emptyProductDraft,
  readProductDraft,
  writeProductDraft,
  type ProductDraft,
} from "./product-draft";
import { createMatrixOption } from "./variant-matrix";
import type { ProductFormState } from "./useProductFormState";

/** Restores, autosaves and discards the locally kept draft of a new product. */
export function useProductDraft(productId: string | undefined, storeId: string, adminUserId: string | null | undefined, form: ProductFormState) {
  const [draftRestored, setDraftRestored] = useState(false);
  const restoredForRef = useRef<string | null>(null);
  const {
    sku, barcode, barcodeSource, slug, priceInput, originalPriceInput, brand, stock, costInput, costIsFree,
    sortOrder, isFeatured, isOnSale, isDeal, translations, images, categoryIds, specs,
    matrixEnabled, matrixOptions, matrixRows,
  } = form;

  const applyDraft = (draft: ProductDraft) => {
    form.setSku(draft.sku);
    form.setBarcode(draft.barcode ?? "");
    form.setBarcodeSource(draft.barcodeSource === "internal" ? "internal" : "manufacturer");
    form.setSlug(draft.slug);
    form.setPriceInput(draft.priceInput);
    form.setOriginalPriceInput(draft.originalPriceInput);
    form.setBrand(draft.brand);
    form.setStock(draft.stock);
    form.setCostInput(draft.costInput);
    form.setCostIsFree(draft.costIsFree);
    form.setSortOrder(draft.sortOrder);
    form.setIsFeatured(draft.isFeatured);
    form.setIsOnSale(draft.isOnSale);
    form.setIsDeal(draft.isDeal);
    form.setTranslations(draft.translations);
    form.setImages(draft.images);
    form.setCategoryIds(draft.categoryIds);
    form.setSpecs(draft.specs);
    form.setMatrixEnabled(Boolean(draft.matrixEnabled));
    form.setMatrixOptions(draft.matrixOptions?.length ? draft.matrixOptions : [createMatrixOption()]);
    form.setMatrixRows(draft.matrixRows ?? []);
  };

  useEffect(() => {
    if (productId || !adminUserId) return;
    const key = draftStorageKey(storeId, adminUserId);
    if (restoredForRef.current === key) return;
    restoredForRef.current = key;
    const saved = readProductDraft(storeId, adminUserId);
    if (saved) {
      applyDraft(saved);
      setDraftRestored(true);
    }
  }, [productId, storeId, adminUserId]);

  useEffect(() => {
    if (productId || !adminUserId) return;
    const key = draftStorageKey(storeId, adminUserId);
    if (restoredForRef.current !== key) return;
    writeProductDraft(storeId, adminUserId, {
      sku,
      ...(barcode.trim() ? { barcode, barcodeSource } : {}),
      slug, priceInput, originalPriceInput, brand, stock, costInput, costIsFree,
      sortOrder, isFeatured, isOnSale, isDeal, translations, images, categoryIds, specs,
      matrixEnabled, matrixOptions, matrixRows,
    });
  }, [
    productId, storeId, adminUserId,
    sku, barcode, barcodeSource, slug, priceInput, originalPriceInput, brand, stock, costInput, costIsFree,
    sortOrder, isFeatured, isOnSale, isDeal, translations, images, categoryIds, specs,
    matrixEnabled, matrixOptions, matrixRows,
  ]);

  const handleDiscardDraft = () => {
    if (adminUserId) clearProductDraft(storeId, adminUserId);
    applyDraft(emptyProductDraft());
    form.setMatrixTruncated(false);
    form.setMatrixError(undefined);
    form.setFieldErrors({});
    form.setError("");
    setDraftRestored(false);
  };

  return { draftRestored, handleDiscardDraft };
}
