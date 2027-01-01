import { useState, useEffect, useCallback, useRef } from "react";
import { Link, useRoute } from "wouter";
import { ArrowLeft, CheckCircle2, Copy, RotateCcw, Trash2, AlertTriangle } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import type { TranslationKey } from "@/lib/i18n/messages";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { receiptErrorKey } from "@/lib/receipt-error";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { ReceiptScannerBar } from "@/components/admin/ReceiptScannerBar";
import { ReceiptLinesTable, type ReceiptLineItem } from "@/components/admin/ReceiptLinesTable";
import { ReceiptCostSummary } from "@/components/admin/ReceiptCostSummary";
import type { ReceiptDetailResponse } from "./receipt-detail/types";
import { ReceiptHeaderCard } from "./receipt-detail/ReceiptHeaderCard";
import { ConfirmReceiptDialog } from "./receipt-detail/ConfirmReceiptDialog";
import { ReverseReceiptDialog } from "./receipt-detail/ReverseReceiptDialog";
import { useReceiptActions } from "./receipt-detail/useReceiptActions";
import { useReceiptHeaderEdit } from "./receipt-detail/useReceiptHeaderEdit";
import { useReceiptReview } from "./receipt-detail/useReceiptReview";

export type { ReceiptDetailResponse } from "./receipt-detail/types";

export default function ReceiptDetailPage({ id: propId }: { id?: string }) {
  const [, params] = useRoute("/admin/receipts/:id");
  const receiptId = propId || params?.id;
  const { t } = useI18n();
  const { can } = useAdminRole();
  // #541: same keys as the receipt routes: cost needs money.view, drafts stock.manage, reversing stock.adjust.
  const seesCost = can("money.view");
  const canEdit = can("stock.manage");
  const { confirm, dialogProps } = useConfirm();

  const [receipt, setReceipt] = useState<ReceiptDetailResponse | null>(null);
  const [lines, setLines] = useState<ReceiptLineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<TranslationKey | null>(null);
  // A receipt already on the screen stays there when a later read fails, so nothing being typed is lost.
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [linesOnTheWay, setLinesOnTheWay] = useState(0);
  const readSeq = useRef(0); // an answer to an older read is dropped
  const shownId = useRef<string | undefined>(undefined);

  /** Null when the read failed or a newer one took over. */
  const fetchReceipt = useCallback(async (): Promise<ReceiptDetailResponse | null> => {
    if (!receiptId) return null;
    const mine = ++readSeq.current;
    try {
      setLoading(true);
      setErrorMsg(null);
      setLoadError(null);
      const data = await adminJson<ReceiptDetailResponse>(apiUrl(`/admin/receipts/${receiptId}`));
      if (mine !== readSeq.current) return null;
      shownId.current = receiptId;
      const now = { ...data, lines: Array.isArray(data?.lines) ? data.lines : [] };
      setReceipt(now);
      setLines(now.lines);
      setRefreshFailed(false);
      return now;
    } catch (err: unknown) {
      if (mine !== readSeq.current) return null;
      if (shownId.current === receiptId) {
        setRefreshFailed(true);
        return null;
      }
      setReceipt(null);
      setLoadError(receiptErrorKey(err, "Admin.Receipts.loadFailed"));
      return null;
    } finally {
      if (mine === readSeq.current) setLoading(false);
    }
  }, [receiptId]);

  useEffect(() => {
    fetchReceipt();
  }, [fetchReceipt]);

  const headerEdit = useReceiptHeaderEdit({
    receipt, receiptId, seesCost, fetchReceipt, setErrorMsg, setActionLoading,
  });
  const {
    reverseOpen, setReverseOpen, reverseReason, setReverseReason,
    reverseError, setReverseError, handleAddLine, handleUpdateLine, handleDeleteLine,
    handleDiscardDraft, postReceipt, typedCosts, waitForUpdates, handleReverse, submitReverse, makeCopy,
  } = useReceiptActions({
    receiptId, receipt, lines, seesCost, fetchReceipt, actionLoading, setActionLoading, setErrorMsg, confirm,
  });
  const { checking, review, openReview, closeReview, onUnfinishedChange } = useReceiptReview({ seesCost, fetchReceipt, waitForUpdates });

  // Refetches after a line edit keep the page mounted, so focus and drafts survive.
  if (loading && !receipt) {
    return (
      <div className="text-center py-12 text-sm text-muted-foreground">
        {t("Admin.Common.loading")}
      </div>
    );
  }
  if (!receipt) {
    if (loadError) {
      return (
        <div className="max-w-3xl mx-auto space-y-4">
          <Link
            href="/admin/receipts"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft size={14} /> {t("Admin.Receipts.backToList")}
          </Link>
          <div
            role="alert"
            aria-live="polite"
            className="bg-destructive/10 border border-destructive/30 text-destructive rounded-xl px-5 py-4 flex items-center justify-between gap-4 flex-wrap"
          >
            <div className="space-y-0.5">
              <p className="text-sm font-semibold">{t("Admin.Common.error")}</p>
              <p className="text-xs opacity-90">{t(loadError)}</p>
            </div>
            <button
              type="button"
              onClick={() => void fetchReceipt()}
              className="px-3 py-1.5 rounded-lg border border-destructive/40 bg-background text-foreground text-xs font-medium hover:bg-muted transition"
            >
              {t("Admin.Common.retry")}
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="text-center py-12 text-sm text-muted-foreground">
        {t("Admin.Receipts.empty")}
      </div>
    );
  }

  const isDraftStatus = receipt.status === "draft";
  const isDraft = isDraftStatus && canEdit;
  const isPosted = receipt.status === "posted";
  // A seller confirms a receipt too (S3) but reads no cost; a missing one is refused at posting (ST060).
  const missingCostCount = seesCost ? lines.filter((l) => l.unit_cost == null).length : 0;

  const hasExtraCosts = (receipt.additional_costs ?? 0) > 0;

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between gap-4">
        <Link
          href="/admin/receipts"
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft size={14} /> {t("Admin.Receipts.backToList")}
        </Link>
        <div className="flex items-center gap-2">
          {isDraft && (
            <button
              type="button"
              onClick={handleDiscardDraft}
              disabled={actionLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-destructive/40 text-destructive rounded-lg text-xs font-medium hover:bg-destructive/10 disabled:opacity-50 transition"
            >
              <Trash2 size={14} /> {t("Admin.Common.delete")}
            </button>
          )}
          {isDraft && (
            <button
              type="button"
              onClick={() => void openReview()}
              disabled={actionLoading || checking || lines.length === 0 || missingCostCount > 0 || linesOnTheWay > 0 || refreshFailed}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition"
            >
              <CheckCircle2 size={16} /> {t("Admin.Receipts.post")}
            </button>
          )}
          {/* `copy` is null when nothing was made from this reversed receipt yet, and missing from an older API. */}
          {receipt.status === "reversed" && receipt.copy === null && canEdit && (
            <button
              type="button"
              onClick={() => void makeCopy()}
              disabled={actionLoading}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition"
            >
              <Copy size={16} /> {t("Admin.Receipts.makeCopy")}
            </button>
          )}
          {isPosted && can("stock.adjust") && (
            <button
              type="button"
              onClick={handleReverse}
              disabled={actionLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-destructive/40 text-destructive rounded-lg text-xs font-medium hover:bg-destructive/10 transition disabled:opacity-50"
            >
              <RotateCcw size={14} /> {t("Admin.Receipts.reverse")}
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div role="alert" aria-live="polite" className="p-3 text-sm text-destructive bg-destructive/10 rounded-xl">
          {errorMsg}
        </div>
      )}

      {refreshFailed && (
        <div role="alert" className="p-3 text-sm text-destructive bg-destructive/10 rounded-xl flex flex-wrap items-center justify-between gap-2">
          {t("Admin.Receipts.refreshFailed")}
          <button
            type="button"
            onClick={() => void fetchReceipt()}
            className="px-3 py-1.5 rounded-lg border border-destructive/40 bg-background text-foreground text-xs font-medium hover:bg-muted transition"
          >
            {t("Admin.Common.retry")}
          </button>
        </div>
      )}

      {isDraft && missingCostCount > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="p-3 text-sm text-warning-text bg-warning/10 border border-warning/30 rounded-xl flex items-center gap-2"
        >
          <AlertTriangle size={16} className="shrink-0 text-warning" aria-hidden="true" />
          <span>
            {t("Admin.Receipts.missingCostLines").replace("{count}", String(missingCostCount))}
          </span>
        </div>
      )}

      <ReceiptHeaderCard
        receipt={receipt}
        isDraft={isDraftStatus}
        canEdit={canEdit}
        isPosted={isPosted}
        seesCost={seesCost}
        actionLoading={actionLoading}
        edit={headerEdit}
      />

      {isDraft && (
        <div className="bg-muted/10 border border-border rounded-xl p-4">
          <ReceiptScannerBar
            key={receipt.id}
            seesCost={seesCost}
            canLookup={can("counter.view")}
            canCreateProduct={can("products.manage")}
            disabled={actionLoading}
            nextSortOrder={lines.reduce((max, l) => Math.max(max, l.sort_order ?? 0), 0) + 1}
            onAddLine={handleAddLine}
            onRefresh={fetchReceipt}
            onPendingChange={setLinesOnTheWay}
            onUnfinishedChange={onUnfinishedChange}
          />
        </div>
      )}

      <ReceiptLinesTable
        lines={lines}
        isDraft={isDraft}
        seesCost={seesCost}
        showLanded={hasExtraCosts && lines.some((l) => l.landed_unit_cost != null)}
        typedCosts={typedCosts}
        onDeleteLine={handleDeleteLine}
        onUpdateLine={handleUpdateLine}
      />

      {seesCost && (lines.length > 0 || hasExtraCosts) && (
        <ReceiptCostSummary lines={lines} additionalCosts={receipt.additional_costs} />
      )}

      <ConfirmDialog
        {...dialogProps}
        confirmLabel={t("Admin.Common.confirm")}
        cancelLabel={t("Admin.Common.cancel")}
      />

      {review && isDraft && (
        <ConfirmReceiptDialog
          receipt={receipt}
          lines={lines}
          seesCost={seesCost}
          typedCosts={typedCosts}
          unfinished={review}
          waiting={linesOnTheWay > 0}
          onConfirm={() => {
            closeReview();
            void postReceipt();
          }}
          onCancel={closeReview}
        />
      )}

      <ReverseReceiptDialog
        open={reverseOpen}
        setOpen={setReverseOpen}
        receiptNumber={receipt.receipt_number}
        actionLoading={actionLoading}
        reason={reverseReason}
        setReason={setReverseReason}
        error={reverseError}
        setError={setReverseError}
        onSubmit={submitReverse}
      />
    </div>
  );
}
