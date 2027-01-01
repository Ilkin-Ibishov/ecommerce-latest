import { AdminApiError } from "@/lib/admin-fetch";
import type { ProductFormState } from "./useProductFormState";
import type { FormCopy, Translate } from "./validate-product";

/** Puts a failed save's reason on the field it belongs to and in the page banner. */
export function showSaveError(
  err: unknown,
  { form, useMatrix, t, copy }: { form: ProductFormState; useMatrix: boolean; t: Translate; copy: FormCopy },
) {
  const { setFieldErrors, setError, setMatrixError } = form;
  const apiCode = err instanceof AdminApiError ? err.code : undefined;
  const rawMessage = err instanceof Error ? err.message : t("Admin.Common.error");
  if (apiCode === "products_slug_key" || /products_slug_key|slug is already in use/i.test(rawMessage)) {
    setFieldErrors({ slug: copy.duplicateSlug });
    setError(copy.duplicateSlug);
  } else if (apiCode === "variant_option_combo_exists") {
    setMatrixError(t("Admin.Variants.optionComboExists"));
    setError(t("Admin.Variants.optionComboExists"));
  } else if (
    apiCode === "products_sku_key" ||
    apiCode === "duplicate_sku" ||
    /products_sku_key|product_variants_sku_key|sku is already in use/i.test(rawMessage)
  ) {
    if (useMatrix) setMatrixError(copy.duplicateSku);
    else setFieldErrors({ sku: copy.duplicateSku });
    setError(copy.duplicateSku);
  } else if (
    apiCode === "variant_barcodes_store_barcode_key" ||
    apiCode === "duplicate_barcode" ||
    /uq_variant_barcodes_store_barcode|barcode is already assigned/i.test(rawMessage)
  ) {
    if (useMatrix) setMatrixError(copy.duplicateBarcode);
    else setFieldErrors({ barcode: copy.duplicateBarcode });
    setError(copy.duplicateBarcode);
  } else if (apiCode === "cost_free_tick_required") {
    if (useMatrix) setMatrixError(copy.costFreeTickRequired);
    setError(copy.costFreeTickRequired);
  } else if (apiCode === "invalid_price") {
    if (useMatrix) setMatrixError(t("Admin.ProductForm.invalidPrice"));
    setError(t("Admin.ProductForm.invalidPrice"));
  } else if (/duplicate key|violates|constraint|^conflict$/i.test(rawMessage)) {
    setError(copy.saveConflict);
  } else {
    setError(rawMessage);
  }
}
