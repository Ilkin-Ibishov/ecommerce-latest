import { useState } from "react";
import { useLocation } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { clearProductDraft } from "./product-draft";
import { buildProductBody } from "./product-payload";
import { showSaveError } from "./save-error";
import { validateProduct, type FormCopy, type Translate } from "./validate-product";
import type { ProductFormState } from "./useProductFormState";

export function useProductSave({ productId, form, useMatrix, storeId, adminUserId, formIdPrefix, t, copy }: {
  productId: string | undefined;
  form: ProductFormState;
  useMatrix: boolean;
  storeId: string;
  adminUserId: string | null | undefined;
  formIdPrefix: string;
  t: Translate;
  copy: FormCopy;
}) {
  const [, navigate] = useLocation();
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    const { nextErrors, nextMatrixError, typedSlug, trimmedSlug, parsedPrice, parsedOrig, parsedCost } =
      validateProduct(form, { productId, useMatrix, t, copy });

    if (Object.keys(nextErrors).length > 0 || nextMatrixError) {
      form.setFieldErrors(nextErrors);
      form.setMatrixError(nextMatrixError);
      form.setError(nextMatrixError ?? Object.values(nextErrors)[0] ?? t("Admin.ProductForm.validationError"));
      const firstKey = (["title", "slug", "price", "originalPrice", "cost", "category"] as const).find((k) => nextErrors[k]);
      if (firstKey) {
        document.getElementById(`${formIdPrefix}-${firstKey}`)?.focus();
      } else if (nextMatrixError) {
        document.getElementById("variant-matrix-error")?.focus();
      }
      return;
    }

    if (trimmedSlug !== typedSlug) form.setSlug(trimmedSlug); // show the made-up address, so a "taken" answer says what to change
    form.setFieldErrors({});
    form.setMatrixError(undefined);
    setSaving(true);
    form.setError("");
    const body = buildProductBody(form, { productId, useMatrix, trimmedSlug, parsedPrice, parsedOrig, parsedCost });
    try {
      const url = productId ? apiUrl(`/admin/products/${productId}`) : apiUrl("/admin/products");
      const method = productId ? "PATCH" : "POST";
      await adminJson<{ id?: string; success?: boolean }>(url, { method, body: JSON.stringify(body) });
      if (!productId && adminUserId) clearProductDraft(storeId, adminUserId);
      navigate("/admin/products");
    } catch (err: unknown) {
      showSaveError(err, { form, useMatrix, t, copy });
      setSaving(false);
    }
  };

  return { saving, handleSave };
}
