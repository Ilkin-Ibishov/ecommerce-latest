import { useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import type { DefaultVariantCallbacks, RefetchVariants, VariantItem } from "./types";

export function useVariantLifecycle({
  editingId,
  setEditingId,
  fetchVariants,
  onDefaultVariantBarcodeChange,
  onDefaultVariantChange,
}: DefaultVariantCallbacks & { editingId: string | null; setEditingId: (id: string | null) => void; fetchVariants: RefetchVariants }) {
  const { t } = useI18n();
  const [lifecycleBusyId, setLifecycleBusyId] = useState<string | null>(null);
  const [lifecycleError, setLifecycleError] = useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<VariantItem | null>(null);

  const runLifecycleAction = async (v: VariantItem, action: "set-default" | "archive" | "restore") => {
    setLifecycleBusyId(v.id);
    setLifecycleError(null);
    try {
      const res = await adminFetch(apiUrl(`/admin/variants/${v.id}/${action}`), { method: "POST" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        if (json.code === "ST219" || json.error === "variant_is_default") {
          setLifecycleError(t("Admin.Variants.archiveDefaultBlocked"));
        } else if (json.code === "ST220" || json.error === "variant_has_active_reservations") {
          setLifecycleError(t("Admin.Variants.archiveReservationsBlocked"));
        } else if (json.code === "ST217" || json.error === "product_in_gift_box") {
          setLifecycleError(t("Admin.Variants.archiveGiftBoxBlocked"));
        } else {
          const fallback = action === "set-default"
            ? t("Admin.Variants.setDefaultFailed")
            : action === "archive"
              ? t("Admin.Variants.archiveFailed")
              : t("Admin.Variants.restoreFailed");
          setLifecycleError(json.error || fallback);
        }
        return;
      }
      if (action === "set-default") {
        onDefaultVariantBarcodeChange?.(v.barcode ?? "");
        onDefaultVariantChange?.({ barcode: v.barcode ?? "", price: Number(v.price), sku: v.sku ?? null });
      }
      if (action === "archive" && editingId === v.id) setEditingId(null);
      await fetchVariants(undefined, true);
    } catch {
      setLifecycleError(
        action === "set-default"
          ? t("Admin.Variants.setDefaultFailed")
          : action === "archive"
            ? t("Admin.Variants.archiveFailed")
            : t("Admin.Variants.restoreFailed"),
      );
    } finally {
      setLifecycleBusyId(null);
    }
  };

  return { lifecycleBusyId, lifecycleError, archiveTarget, setArchiveTarget, runLifecycleAction };
}

export type VariantLifecycleState = ReturnType<typeof useVariantLifecycle>;
