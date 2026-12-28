import { ProductVariantManager } from "@/components/admin/ProductVariantManager";
import type { ProductFormState } from "./useProductFormState";

/** The variant manager of a saved product, keeping the form's default-variant fields in step with it. */
export function ExistingProductVariants({ productId, form, onVariantsChanged, setInitialSnapshot }: {
  productId: string;
  form: ProductFormState;
  onVariantsChanged: () => void;
  setInitialSnapshot: (update: (prev: string | null) => string | null) => void;
}) {
  const { setBarcode, setInitialBarcode, originalPriceInput, setOriginalPriceInput, setPriceInput, setSku, isOnSale, setIsOnSale } = form;
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      <ProductVariantManager
        productId={productId}
        onVariantsChanged={onVariantsChanged}
        onDefaultVariantBarcodeChange={(nextCode) => {
          setBarcode(nextCode);
          setInitialBarcode(nextCode);
        }}
        onDefaultVariantChange={(next) => {
          const nextBarcode = next.barcode;
          const nextPrice = String(next.price);
          const nextSku = next.sku ?? "";
          const orig = Number(originalPriceInput);
          const clearSale = originalPriceInput.trim() !== "" && Number.isFinite(orig) && orig <= next.price;
          setBarcode(nextBarcode);
          setInitialBarcode(nextBarcode);
          setPriceInput(nextPrice);
          setSku(nextSku);
          if (clearSale) {
            setOriginalPriceInput("");
            if (isOnSale) setIsOnSale(false);
          }
          // M1: keep baseline snapshot aligned with the already-committed default variant change.
          setInitialSnapshot((prev) => {
            if (!prev) return prev;
            try {
              const parsed = JSON.parse(prev) as Record<string, unknown>;
              return JSON.stringify({
                ...parsed,
                barcode: nextBarcode,
                priceInput: nextPrice,
                sku: nextSku,
                ...(clearSale ? { originalPriceInput: "", isOnSale: false } : {}),
              });
            } catch {
              return prev;
            }
          });
        }}
      />
    </div>
  );
}
