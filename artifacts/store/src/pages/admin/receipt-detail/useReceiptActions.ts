import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useLocation } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { AdminApiError, adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { toast } from "@/hooks/use-toast";
import type { ReceiptLineItem } from "@/components/admin/ReceiptLinesTable";
import type { SavedLine } from "@/components/admin/receipt-entry/types";
import { deleteQuestion, goodsText } from "./goods-text";
import type { ReceiptDetailResponse, ReceiptLink } from "./types";

interface Params {
  receiptId: string | undefined;
  receipt: ReceiptDetailResponse | null;
  lines: ReceiptLineItem[];
  /** money.view. */
  seesCost: boolean;
  fetchReceipt: () => Promise<unknown>;
  actionLoading: boolean;
  setActionLoading: Dispatch<SetStateAction<boolean>>;
  setErrorMsg: Dispatch<SetStateAction<string | null>>;
  confirm: ReturnType<typeof useConfirm>["confirm"];
}

export function useReceiptActions({
  receiptId,
  receipt,
  lines,
  seesCost,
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

  // Without money.view the server never says what a line costs. What this person typed is kept only to warn them.
  const [typedCosts, setTypedCosts] = useState<Record<string, number>>({});
  const keepTypedCost = (lineId: string | undefined, cost: number | undefined) => {
    if (!seesCost && lineId && cost !== undefined) setTypedCosts((all) => ({ ...all, [lineId]: cost }));
  };

  /** Null when the line was not saved: the entry bar keeps it on the screen and reads the receipt again itself. */
  const handleAddLine = async (
    variantId: string, quantity: number, unitCost: number | undefined, sortOrder: number, entryId: string,
  ): Promise<SavedLine | null> => {
    if (!receiptId) return null;
    try {
      const saved = await adminJson<SavedLine>(apiUrl(`/admin/receipts/${receiptId}/lines`), {
        method: "POST",
        body: JSON.stringify({ variant_id: variantId, quantity, unit_cost: unitCost, sort_order: sortOrder, entry_id: entryId }),
      });
      keepTypedCost(saved.id, unitCost);
      return saved;
    } catch {
      return null;
    }
  };

  const updateLine = async (lineId: string, updates: { quantity?: number; unit_cost?: number }) => {
    if (!receiptId) return;
    setErrorMsg(null);
    await adminJson<{ success: boolean }>(apiUrl(`/admin/receipts/${receiptId}/lines/${lineId}`), {
      method: "PATCH",
      body: JSON.stringify(updates),
    });
    keepTypedCost(lineId, updates.unit_cost);
    await fetchReceipt();
  };

  // A field saves when it loses the focus, so a click on "Qəbzi təsdiqlə" starts a save too. The question waits for it.
  const updates = useRef(new Set<Promise<void>>());
  const handleUpdateLine = (lineId: string, changes: { quantity?: number; unit_cost?: number }) => {
    const save = updateLine(lineId, changes);
    updates.current.add(save);
    const done = () => { updates.current.delete(save); };
    save.then(done, done);
    return save;
  };
  const waitForUpdates = async () =>
    (await Promise.allSettled([...updates.current])).every((r) => r.status === "fulfilled");

  const handleDeleteLine = async (lineId: string): Promise<void> => {
    if (!receiptId || lineBusy) return;
    const target = lines.find((l) => l.id === lineId);
    if (!target) return;
    confirm({
      title: t("Admin.Common.delete"),
      message: deleteQuestion(t, target),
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

  /** Runs after the person agreed in ConfirmReceiptDialog. */
  const postReceipt = async () => {
    if (!receiptId) return;
    setActionLoading(true);
    setErrorMsg(null);
    try {
      await adminJson<{ success: boolean }>(apiUrl(`/admin/receipts/${receiptId}/post`), { method: "POST" });
      toast({
        description: t("Admin.Receipts.postedMessage")
          .replace("{number}", receipt?.receipt_number ?? "")
          .replace("{goods}", () => goodsText(t, lines)),
        variant: "success",
        duration: 5000,
      });
      await fetchReceipt();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : t("Admin.Common.error"));
    } finally {
      setActionLoading(false);
    }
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

  /** One draft per reversed receipt: when another person was first, the server answers with theirs. */
  const makeCopy = async () => {
    if (!receiptId || actionLoading) return;
    setActionLoading(true);
    setErrorMsg(null);
    try {
      const copy = await adminJson<ReceiptLink>(apiUrl(`/admin/receipts/${receiptId}/copy`), { method: "POST" });
      setLocation(`/admin/receipts/${copy.id}`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : t("Admin.Common.error"));
    } finally {
      setActionLoading(false);
    }
  };

  return {
    makeCopy,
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
    postReceipt,
    typedCosts,
    waitForUpdates,
    handleReverse,
    submitReverse,
  };
}
