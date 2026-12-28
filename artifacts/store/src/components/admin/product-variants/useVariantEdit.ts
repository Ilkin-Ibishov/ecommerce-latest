import { useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { EMPTY_VARIANT_DRAFT, parseLowStockThreshold, type VariantDraft } from "./VariantFormFields";
import { readVariantError, selectedOptionIds, validatePrice } from "./variant-helpers";
import type { ProductOptionTypeDto } from "./ProductOptionsPanel";
import type { DefaultVariantCallbacks, RefetchVariants, VariantItem } from "./types";

export function useVariantEdit({
  editsVariants,
  optionTypes,
  fetchVariants,
  onDefaultVariantBarcodeChange,
  onDefaultVariantChange,
}: DefaultVariantCallbacks & { editsVariants: boolean; optionTypes: ProductOptionTypeDto[]; fetchVariants: RefetchVariants }) {
  const { t } = useI18n();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<VariantDraft>(EMPTY_VARIANT_DRAFT);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const patchEdit = (patch: Partial<VariantDraft>) => setEditDraft((d) => ({ ...d, ...patch }));

  const startEdit = (v: VariantItem) => {
    setEditingId(v.id);
    const optionValues: Record<string, string> = {};
    for (const opt of v.options ?? []) optionValues[opt.option_type_id] = opt.option_value_id;
    setEditDraft({
      ...EMPTY_VARIANT_DRAFT,
      sku: v.sku ?? "",
      barcode: v.barcode ?? "",
      price: String(Number(v.price ?? 0)),
      uom: v.unit_of_measure ?? "",
      costPrice: v.cost_price == null ? "" : String(Number(v.cost_price)),
      costIsFree: Boolean(v.cost_is_free),
      trackStock: v.track_stock !== false,
      lowThreshold: v.low_stock_threshold != null ? String(v.low_stock_threshold) : "",
      optionValues,
    });
    setEditError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent, variant: VariantItem) => {
    e.preventDefault();
    if (!editsVariants) return;
    const priceCheck = validatePrice(t, editDraft.price, editDraft.trackStock);
    if (!priceCheck.ok) { setEditError(priceCheck.message); return; }

    const rawCost = editDraft.costPrice.trim();
    const initialCostStr = variant.cost_price == null ? "" : String(Number(variant.cost_price));
    const costChanged = rawCost !== initialCostStr || editDraft.costIsFree !== Boolean(variant.cost_is_free);
    let costPayload: Record<string, unknown> = {};
    if (costChanged && rawCost !== "") {
      const costNum = Number(rawCost);
      if (!Number.isFinite(costNum) || costNum < 0) { setEditError(t("Admin.Variants.costInvalid")); return; }
      if (costNum === 0 && editDraft.trackStock && !editDraft.costIsFree) { setEditError(t("Admin.Variants.costFreeTickRequired")); return; }
      costPayload = { cost_price: costNum, ...(costNum === 0 && editDraft.costIsFree ? { cost_is_free: true } : {}) };
    } else if (costChanged && rawCost === "" && variant.cost_price != null) {
      setEditError(t("Admin.Variants.costInvalid"));
      return;
    }

    setEditSaving(true);
    setEditError(null);
    try {
      const payload: Record<string, unknown> = {
        sku: editDraft.sku.trim() || null,
        barcode: editDraft.barcode.trim() || null,
        price: priceCheck.value,
        unit_of_measure: editDraft.uom.trim() || variant.unit_of_measure || "pcs",
        ...costPayload,
        low_stock_threshold: parseLowStockThreshold(editDraft.trackStock, editDraft.lowThreshold),
        ...(optionTypes.length > 0 ? { option_value_ids: selectedOptionIds(editDraft.optionValues) } : {}),
      };
      if (editDraft.trackStock !== (variant.track_stock !== false)) {
        payload.track_stock = editDraft.trackStock;
      }
      const res = await adminFetch(apiUrl(`/admin/variants/${variant.id}`), {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        throw new Error(await readVariantError(res, t("Admin.Barcode.duplicateBarcode"), t("Admin.Variants.optionComboExists"), t("Admin.Variants.updateFailed")));
      }
      setEditingId(null);
      if (variant.is_default) {
        onDefaultVariantBarcodeChange?.(editDraft.barcode.trim());
        const nextPrice = Number(editDraft.price);
        if (Number.isFinite(nextPrice)) {
          onDefaultVariantChange?.({
            barcode: editDraft.barcode.trim(),
            price: nextPrice,
            sku: editDraft.sku.trim() || null,
          });
        }
      }
      await fetchVariants(undefined, true);
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : t("Admin.Variants.updateFailed"));
    } finally {
      setEditSaving(false);
    }
  };

  return { editingId, setEditingId, editDraft, patchEdit, editSaving, editError, startEdit, handleSaveEdit };
}

export type VariantEditState = ReturnType<typeof useVariantEdit>;
