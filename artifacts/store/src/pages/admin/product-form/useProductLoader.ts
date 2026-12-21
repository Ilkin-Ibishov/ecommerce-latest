import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { selectCategoryOptions, selectProductForEdit, selectProductSpecs } from "@/lib/queries/admin-reads";
import { isNoRowError, readErrorText } from "@/lib/supabase/read-error";
import { LANGS, defaultTranslations } from "./constants";
import type { ImageItem, SpecRow } from "./constants";

/** Setters of the page's form state, populated when an existing product loads. */
export interface ProductLoaderSetters {
  setAllCategories: (v: any[]) => void;
  setLoadError: (v: string | null) => void;
  /** No product with this id in the store (deleted, a wrong link or another store's id). */
  setNotFound: (v: boolean) => void;
  setLoadingProduct: (v: boolean) => void;
  setSku: (v: string) => void;
  setBarcode: (v: string) => void;
  setBarcodeSource: (v: "manufacturer" | "internal") => void;
  setInitialBarcode: (v: string) => void;
  setSlug: (v: string) => void;
  setPriceInput: (v: string) => void;
  setOriginalPriceInput: (v: string) => void;
  setBrand: (v: string) => void;
  setStock: (v: number) => void;
  setSortOrder: (v: number) => void;
  setIsFeatured: (v: boolean) => void;
  setIsOnSale: (v: boolean) => void;
  setIsDeal: (v: boolean) => void;
  setTranslations: (v: typeof defaultTranslations) => void;
  setImages: (v: ImageItem[]) => void;
  setCategoryIds: (v: string[]) => void;
  setSpecs: (v: SpecRow[]) => void;
  setInitialSnapshot: (v: string | null) => void;
}

/** Main categories in their manual order, each followed by its subcategories (S12c); a sub carries its parent's names. */
type CategoryOptionRow = { id: string; slug: string; parent_id: string | null; position: number | null; category_translations: unknown };
type CategoryOption = CategoryOptionRow & { parent_translations?: unknown; parent_slug?: string };

function orderCategoryOptions(rows: CategoryOptionRow[]): CategoryOption[] {
  const byPosition = (a: CategoryOptionRow, b: CategoryOptionRow) => (a.position ?? 0) - (b.position ?? 0) || String(a.slug).localeCompare(String(b.slug));
  const roots = rows.filter((r) => !r.parent_id).sort(byPosition);
  const out: CategoryOption[] = [];
  for (const root of roots) {
    out.push(root);
    for (const sub of rows.filter((r) => r.parent_id === root.id).sort(byPosition)) {
      out.push({ ...sub, parent_translations: root.category_translations, parent_slug: root.slug });
    }
  }
  return out;
}

export function useProductLoader(productId: string | undefined, retryCount: number, s: ProductLoaderSetters) {
  useEffect(() => {
    const supabase = createClient();
    selectCategoryOptions(supabase)
      .then(({ data }: any) => s.setAllCategories(orderCategoryOptions(data ?? [])));

    if (productId) {
      (async () => {
        const [productRes, specsRes] = await Promise.all([
          selectProductForEdit(supabase, productId),
          selectProductSpecs(supabase, productId),
        ]);
        if (productRes.error) {
          if (isNoRowError(productRes.error)) s.setNotFound(true);
          else s.setLoadError(readErrorText(productRes.error, "load_failed"));
          s.setLoadingProduct(false);
          return;
        }
        const data = productRes.data;
        const loadedTranslations = data
          ? LANGS.map((lang) => ({
              lang_code: lang,
              title: data.product_translations?.find((t: any) => t.lang_code === lang)?.title ?? "",
              description: data.product_translations?.find((t: any) => t.lang_code === lang)?.description ?? "",
            }))
          : defaultTranslations;
        const loadedImages = data
          ? (data.product_images ?? []).sort((a: any, b: any) => a.sort_order - b.sort_order).map((img: any) => ({ url: img.url, alt_text: img.alt_text ?? "" }))
          : [];
        const loadedCategoryIds = data ? (data.product_categories ?? []).map((pc: any) => pc.category_id) : [];
        const loadedSpecs = specsRes.data?.length
          ? specsRes.data.map((sp: any) => ({ key: sp.spec_key, value: sp.spec_value }))
          : [];
        if (data) {
          const variants = Array.isArray(data.product_variants) ? data.product_variants : [];
          const defaultVar = variants.find((v: { is_default?: boolean }) => v.is_default) ?? variants[0];
          const varBarcodes: Array<{ barcode?: string; source?: string; is_primary?: boolean }> =
            Array.isArray(defaultVar?.variant_barcodes) ? defaultVar.variant_barcodes : [];
          const primaryBc = varBarcodes.find((b) => b.is_primary) ?? varBarcodes[0];
          const loadedBarcode = primaryBc?.barcode ?? "";
          const loadedBarcodeSource: "manufacturer" | "internal" =
            primaryBc?.source === "internal" ? "internal" : "manufacturer";
          const totalOnHand = variants.reduce(
            (sum: number, v: { on_hand?: number | string | null }) => sum + Number(v.on_hand ?? 0),
            0,
          );
          const loadedSku = data.sku ?? "";
          const loadedSlug = data.slug ?? "";
          const loadedPrice = data.price != null ? String(data.price) : "";
          const loadedOrig =
            data.original_price != null && Number(data.original_price) > 0
              ? String(data.original_price)
              : "";
          const loadedSortOrder = data.sort_order ?? 0;
          const loadedBrand = data.brand ?? "";
          s.setSku(loadedSku);
          s.setBarcode(loadedBarcode);
          s.setBarcodeSource(loadedBarcodeSource);
          s.setInitialBarcode(loadedBarcode);
          s.setSlug(loadedSlug);
          s.setPriceInput(loadedPrice);
          s.setStock(totalOnHand);
          s.setSortOrder(loadedSortOrder); s.setIsFeatured(data.is_featured);
          s.setIsOnSale(data.is_on_sale); s.setIsDeal(data.is_deal_of_day);
          s.setBrand(loadedBrand);
          s.setOriginalPriceInput(loadedOrig);
          s.setTranslations(loadedTranslations);
          s.setImages(loadedImages);
          s.setCategoryIds(loadedCategoryIds);
          if (loadedSpecs.length) s.setSpecs(loadedSpecs);
          s.setInitialSnapshot(
            JSON.stringify({
              sku: loadedSku,
              barcode: loadedBarcode,
              slug: loadedSlug,
              priceInput: loadedPrice,
              originalPriceInput: loadedOrig,
              brand: loadedBrand,
              stock: totalOnHand,
              sortOrder: loadedSortOrder,
              isFeatured: data.is_featured,
              isOnSale: data.is_on_sale,
              isDeal: data.is_deal_of_day,
              translations: loadedTranslations,
              images: loadedImages,
              categoryIds: loadedCategoryIds,
              specs: loadedSpecs,
            }),
          );
        } else if (loadedSpecs.length) {
          s.setSpecs(loadedSpecs);
        }
        s.setLoadingProduct(false);
      })();
    }
  }, [productId, retryCount]);
}
