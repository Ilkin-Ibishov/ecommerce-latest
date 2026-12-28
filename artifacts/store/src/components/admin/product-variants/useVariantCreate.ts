import { useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { EMPTY_VARIANT_DRAFT, parseLowStockThreshold, type VariantDraft } from "./VariantFormFields";
import { readVariantError, selectedOptionIds, validatePrice } from "./variant-helpers";
import type { RefetchVariants } from "./types";

export function useVariantCreate(productId: string, editsVariants: boolean, fetchVariants: RefetchVariants) {
  const { t } = useI18n();
  const [showAddForm, setShowAddForm] = useState(false);
  const [addDraft, setAddDraft] = useState<VariantDraft>(EMPTY_VARIANT_DRAFT);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patchAdd = (patch: Partial<VariantDraft>) => setAddDraft((d) => ({ ...d, ...patch }));

  const handleCreateVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editsVariants) return;
    const priceCheck = validatePrice(t, addDraft.price, addDraft.trackStock);
    if (!priceCheck.ok) { setError(priceCheck.message); return; }

    const rawCost = addDraft.costPrice.trim();
    const costNum = Number(rawCost);
    if (rawCost === "" || !Number.isFinite(costNum) || costNum < 0) { setError(t("Admin.Variants.costInvalid")); return; }
    if (costNum === 0 && addDraft.trackStock && !addDraft.costIsFree) { setError(t("Admin.Variants.costFreeTickRequired")); return; }

    const initQty = Number(addDraft.initialQty);
    if (!Number.isFinite(initQty) || initQty < 0) { setError(t("Admin.Variants.initialQtyInvalid")); return; }

    setSaving(true);
    setError(null);
    try {
      const optionValueIds = selectedOptionIds(addDraft.optionValues);
      const res = await adminFetch(apiUrl(`/admin/products/${productId}/variants`), {
        method: "POST",
        body: JSON.stringify({
          sku: addDraft.sku.trim() || null,
          barcode: addDraft.barcode.trim() || null,
          price: priceCheck.value,
          initial_quantity: addDraft.trackStock ? initQty : 0,
          unit_of_measure: addDraft.uom.trim() || "pcs",
          cost_price: costNum,
          ...(costNum === 0 && addDraft.costIsFree ? { cost_is_free: true } : {}),
          track_stock: addDraft.trackStock,
          low_stock_threshold: parseLowStockThreshold(addDraft.trackStock, addDraft.lowThreshold),
          ...(optionValueIds.length > 0 ? { option_value_ids: optionValueIds } : {}),
        }),
      });
      if (!res.ok) {
        throw new Error(await readVariantError(res, t("Admin.Barcode.duplicateBarcode"), t("Admin.Variants.optionComboExists"), t("Admin.Variants.createFailed")));
      }
      setShowAddForm(false);
      setAddDraft((prev) => ({ ...EMPTY_VARIANT_DRAFT, uom: prev.uom }));
      await fetchVariants(undefined, true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t("Admin.Variants.createFailed"));
    } finally {
      setSaving(false);
    }
  };

  return { showAddForm, setShowAddForm, addDraft, patchAdd, saving, error, handleCreateVariant };
}
