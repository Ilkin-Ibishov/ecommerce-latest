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

  const [deleteTarget, setDeleteTarget] = useState<VariantItem | null>(null);

  const failedKey = {
    "set-default": "Admin.Variants.setDefaultFailed",
    archive: "Admin.Variants.archiveFailed",
    restore: "Admin.Variants.restoreFailed",
    delete: "Admin.Variants.deleteFailed",
  } as const;

  // Server error text is never shown: a known code gets its message, anything else the action's own failure.
  const runLifecycleAction = async (v: VariantItem, action: "set-default" | "archive" | "restore" | "delete") => {
    setLifecycleBusyId(v.id);
    setLifecycleError(null);
    try {
      const res = action === "delete"
        ? await adminFetch(apiUrl(`/admin/variants/${v.id}`), { method: "DELETE" })
        : await adminFetch(apiUrl(`/admin/variants/${v.id}/${action}`), { method: "POST" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        if (json.code === "variant_has_history") {
          setLifecycleError(t("Admin.Variants.deleteHistoryBlocked"));
        } else if (action === "delete" && json.code === "variant_is_default") {
          setLifecycleError(t("Admin.Variants.deleteDefaultBlocked"));
        } else if (json.code === "ST219" || json.error === "variant_is_default") {
          setLifecycleError(t("Admin.Variants.archiveDefaultBlocked"));
        } else if (json.code === "ST220" || json.error === "variant_has_active_reservations") {
          setLifecycleError(t("Admin.Variants.archiveReservationsBlocked"));
        } else if (json.code === "ST217" || json.error === "product_in_gift_box") {
          setLifecycleError(t("Admin.Variants.archiveGiftBoxBlocked"));
        } else {
          setLifecycleError(t(failedKey[action]));
        }
        return;
      }
      if (action === "set-default") {
        onDefaultVariantBarcodeChange?.(v.barcode ?? "");
        onDefaultVariantChange?.({ barcode: v.barcode ?? "", price: Number(v.price), sku: v.sku ?? null });
      }
      if ((action === "archive" || action === "delete") && editingId === v.id) setEditingId(null);
      await fetchVariants(undefined, true);
    } catch {
      setLifecycleError(t(failedKey[action]));
    } finally {
      setLifecycleBusyId(null);
    }
  };

  return { lifecycleBusyId, lifecycleError, archiveTarget, setArchiveTarget, deleteTarget, setDeleteTarget, runLifecycleAction };
}

export type VariantLifecycleState = ReturnType<typeof useVariantLifecycle>;
