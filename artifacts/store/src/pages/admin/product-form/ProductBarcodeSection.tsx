import { useLocation } from "wouter";
import { slugFromTitle } from "@/lib/slug";
import { ProductBarcodePanel } from "./ProductBarcodePanel";
import { clearProductDraft } from "./product-draft";
import type { ProductFormState } from "./useProductFormState";

export function ProductBarcodeSection({ productId, form, locale, storeId, adminUserId }: {
  productId: string | undefined;
  form: ProductFormState;
  locale: string;
  storeId: string;
  adminUserId: string | null | undefined;
}) {
  const [, navigate] = useLocation();
  const {
    barcode, setBarcode, barcodeSource, setBarcodeSource, fieldErrors, clearFieldError, translations, setTranslations,
    priceInput, sku, brand, setBrand, images, setImages, slug, setSlug, activeLang,
  } = form;
  return (
    <ProductBarcodePanel
      productId={productId}
      barcode={barcode}
      barcodeSource={barcodeSource}
      error={fieldErrors.barcode}
      productTitle={translations.find((tr) => tr.lang_code === locale)?.title.trim() || translations.find((tr) => tr.title.trim())?.title || ""}
      productPrice={Number(priceInput) || 0}
      productSku={sku}
      hasUserEdits={Boolean(
        translations.some((tr) => tr.title.trim() || tr.description.trim()) ||
        brand.trim() || priceInput.trim() || images.length > 0 || sku.trim()
      )}
      onBarcodeChange={(val, src) => {
        setBarcode(val);
        if (src) setBarcodeSource(src);
        clearFieldError("barcode");
      }}
      onCatalogMatch={(existingId, kind) => {
        if (adminUserId) clearProductDraft(storeId, adminUserId);
        navigate(kind === "bundle" ? `/admin/gift-boxes/${existingId}` : `/admin/products/${existingId}/edit`);
      }}
      onExternalPrefill={(match) => {
        if (match.title) {
          setTranslations((prev) => {
            const hasAnyTitle = prev.some((tr) => tr.title.trim());
            if (hasAnyTitle) return prev;
            return prev.map((tr) => (tr.lang_code === activeLang || tr.lang_code === "az" ? { ...tr, title: match.title } : tr));
          });
          if (!slug.trim()) {
            const autoSlug = slugFromTitle(match.title);
            if (autoSlug) setSlug(autoSlug);
          }
        }
        if (match.brand && !brand.trim()) {
          setBrand(match.brand);
        }
        if (match.images.length > 0) {
          setImages((prev) => {
            const seen = new Set(prev.map((i) => i.url));
            const next = [...prev];
            for (const url of match.images) {
              if (next.length >= 6) break;
              if (!seen.has(url)) {
                seen.add(url);
                next.push({ url, alt_text: match.title || "" });
              }
            }
            return next;
          });
        }
      }}
    />
  );
}
