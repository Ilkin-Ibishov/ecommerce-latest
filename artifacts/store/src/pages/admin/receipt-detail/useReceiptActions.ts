import { useState, type Dispatch, type SetStateAction } from "react";
import { useLocation } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { AdminApiError, adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import type { ReceiptLineItem } from "@/components/admin/ReceiptLinesTable";
import type { ReceiptDetailResponse } from "./types";

interface Params {
  receiptId: string | undefined;
  receipt: ReceiptDetailResponse | null;
  lines: ReceiptLineItem[];
  fetchReceipt: () => Promise<void>;
  actionLoading: boolean;
  setActionLoading: Dispatch<SetStateAction<boolean>>;
  setErrorMsg: Dispatch<SetStateAction<string | null>>;
  confirm: ReturnType<typeof useConfirm>["confirm"];
}

export function useReceiptActions({
  receiptId,
  receipt,
  lines,
  fetchReceipt,
  actionLoading,
  setActionLoading,
  setErrorMsg,
  confirm,
}: Params) {
  const [, setLocation] = useLocation();
  const { t } = useI18n();
  const [lineBusy, setLineBusy] = useState(false);
  const [reverseOpen, setReverseOpen] = useState(false);
  const [reverseReason, setReverseReason] = useState("");
  const [reverseError, setReverseError] = useState<string | null>(null);

  const handleAddLine = async (variantId: string, quantity: number, unitCost?: number) => {
    if (!receiptId || lineBusy) return;
    setLineBusy(true);
    setErrorMsg(null);
    try {
      await adminJson<Record<string, unknown>>(apiUrl(`/admin/receipts/${receiptId}/lines`), {
        method: "POST",
        body: JSON.stringify({ variant_id: variantId, quantity, unit_cost: unitCost }),
      });
      await fetchReceipt();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : t("Admin.Common.error"));
    } finally {
      setLineBusy(false);
    }
  };

  const handleUpdateLine = async (
    lineId: string,
    updates: { quantity?: number; unit_cost?: number },
  ) => {
    if (!receiptId) return;
    setErrorMsg(null);
    await adminJson<{ success: boolean }>(apiUrl(`/admin/receipts/${receiptId}/lines/${lineId}`), {
      method: "PATCH",
      body: JSON.stringify(updates),
    });
    await fetchReceipt();
  };

  const handleDeleteLine = async (lineId: string): Promise<void> => {
    if (!receiptId || lineBusy) return;
    const target = lines.find((l) => l.id === lineId);
    const label = target?.product_title || target?.sku || "";
    confirm({
      title: t("Admin.Common.delete"),
      message: label ? `${t("Admin.Common.delete")} ${label}?` : `${t("Admin.Common.delete")}?`,
      destructive: true,
      onConfirm: async () => {
        if (lineBusy) return;
        setLineBusy(true);
        setErrorMsg(null);
        try {
          await adminJson<{ success: boolean }>(apiUrl(`/admin/receipts/${receiptId}/lines/${lineId}`), {
            method: "DELETE",
          });
          await fetchReceipt();
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : t("Admin.Common.error"));
        } finally {
          setLineBusy(false);
        }
      },
    });
  };

  const handleDiscardDraft = () => {
    if (!receiptId) return;
    confirm({
      title: t("Admin.Common.delete"),
      message: t("Admin.Receipts.discardMessage").replace("{number}", receipt?.receipt_number ?? ""),
      destructive: true,
      onConfirm: async () => {
        setActionLoading(true);
        setErrorMsg(null);
        try {
          await adminJson<{ success: boolean }>(apiUrl(`/admin/receipts/${receiptId}`), { method: "DELETE" });
          setLocation("/admin/receipts");
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : t("Admin.Common.error"));
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  const handlePost = () => {
    if (!receiptId) return;
    confirm({
      title: t("Admin.Receipts.post"),
      message: t("Admin.Receipts.confirmPost"),
      onConfirm: async () => {
        setActionLoading(true);
        setErrorMsg(null);
        try {
          await adminJson<{ success: boolean }>(apiUrl(`/admin/receipts/${receiptId}/post`), { method: "POST" });
          await fetchReceipt();
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : t("Admin.Common.error"));
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  const handleReverse = () => {
    if (!receiptId) return;
    setReverseReason("");
    setReverseError(null);
    setReverseOpen(true);
  };

  const submitReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiptId || actionLoading) return;
    const trimmed = reverseReason.trim();
    if (!trimmed) {
      setReverseError(t("Admin.Receipts.reversalReasonRequired"));
      return;
    }
    setActionLoading(true);
    setReverseError(null);
    setErrorMsg(null);
    try {
      await adminJson<{ success: boolean }>(apiUrl(`/admin/receipts/${receiptId}/reverse`), {
        method: "POST",
        body: JSON.stringify({ reason: trimmed }),
      });
      setReverseOpen(false);
      setReverseReason("");
      await fetchReceipt();
    } catch (err: unknown) {
      if (err instanceof AdminApiError && err.code === "ST063") {
        setReverseError(t("Admin.Receipts.reverseGoodsMovedOut"));
      } else {
        setReverseError(err instanceof Error ? err.message : t("Admin.Common.error"));
      }
    } finally {
      setActionLoading(false);
    }
  };

  return {
    lineBusy,
    reverseOpen,
    setReverseOpen,
    reverseReason,
    setReverseReason,
    reverseError,
    setReverseError,
    handleAddLine,
    handleUpdateLine,
    handleDeleteLine,
    handleDiscardDraft,
    handlePost,
    handleReverse,
    submitReverse,
  };
}
