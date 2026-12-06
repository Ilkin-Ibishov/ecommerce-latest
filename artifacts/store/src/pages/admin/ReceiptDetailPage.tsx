import { useState, useEffect, useCallback, useId } from "react";
import { Link, useRoute, useLocation } from "wouter";
import { ArrowLeft, CheckCircle2, RotateCcw, Edit2, Trash2, AlertTriangle } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ReceiptScannerBar } from "@/components/admin/ReceiptScannerBar";
import { ReceiptLinesTable, type ReceiptLineItem } from "@/components/admin/ReceiptLinesTable";
import { ReceiptCostSummary } from "@/components/admin/ReceiptCostSummary";
import type { SupplierItem } from "@/components/admin/SupplierModal";

export interface ReceiptDetailResponse {
  id: string;
  receipt_number: string;
  supplier_id: string | null;
  supplier_name: string | null;
  posting_date: string;
  reference_note: string | null;
  note: string | null;
  status: "draft" | "posted" | "reversed";
  transaction_id: string | null;
  total_quantity: number;
  total_cost?: number | null;
  additional_costs?: number | null;
  lines: ReceiptLineItem[];
  created_at: string;
  updated_at: string;
}

export default function ReceiptDetailPage({ id: propId }: { id?: string }) {
  const [, params] = useRoute("/admin/receipts/:id");
  const [, setLocation] = useLocation();
  const receiptId = propId || params?.id;
  const { t } = useI18n();
  const { isAdmin } = useAdminRole();
  const { confirm, dialogProps } = useConfirm();

  const supplierFieldId = useId();
  const dateFieldId = useId();
  const refFieldId = useId();
  const costFieldId = useId();
  const noteFieldId = useId();
  const reverseReasonId = useId();

  const [receipt, setReceipt] = useState<ReceiptDetailResponse | null>(null);
  const [lines, setLines] = useState<ReceiptLineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [lineBusy, setLineBusy] = useState(false);
  const [reverseOpen, setReverseOpen] = useState(false);
  const [reverseReason, setReverseReason] = useState("");
  const [reverseError, setReverseError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Header editing state (STK-006)
  const [editingHeader, setEditingHeader] = useState(false);
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [editSupplierId, setEditSupplierId] = useState("");
  const [editPostingDate, setEditPostingDate] = useState("");
  const [editReferenceNote, setEditReferenceNote] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editAdditionalCosts, setEditAdditionalCosts] = useState("");

  const fetchReceipt = useCallback(async () => {
    if (!receiptId) return;
    try {
      setLoading(true);
      setErrorMsg(null);
      const data = await adminJson<ReceiptDetailResponse>(apiUrl(`/admin/receipts/${receiptId}`));
      setReceipt(data);
      setLines(Array.isArray(data?.lines) ? data.lines : []);
    } catch (err: unknown) {
      setReceipt(null);
      setErrorMsg(err instanceof Error ? err.message : "Failed to load receipt");
    } finally {
      setLoading(false);
    }
  }, [receiptId]);

  useEffect(() => {
    fetchReceipt();
  }, [fetchReceipt]);

  const openHeaderEditor = async () => {
    if (!receipt) return;
    setEditSupplierId(receipt.supplier_id ?? "");
    setEditPostingDate(receipt.posting_date ? receipt.posting_date.slice(0, 10) : "");
    setEditReferenceNote(receipt.reference_note ?? "");
    setEditNote(receipt.note ?? "");
    setEditAdditionalCosts(
      receipt.additional_costs != null ? String(receipt.additional_costs) : "",
    );
    setEditingHeader(true);
    try {
      const list = await adminJson<SupplierItem[]>(apiUrl("/admin/suppliers"));
      setSuppliers(Array.isArray(list) ? list : []);
    } catch {
      setSuppliers([]);
    }
  };

  const handleSaveHeader = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiptId) return;
    setActionLoading(true);
    setErrorMsg(null);
    const payload: {
      supplier_id: string | null;
      posting_date?: string;
      reference_note: string | null;
      note: string | null;
      additional_costs?: number;
    } = {
      supplier_id: editSupplierId || null,
      posting_date: editPostingDate ? `${editPostingDate}T12:00:00Z` : undefined,
      reference_note: editReferenceNote.trim() || null,
      note: editNote.trim() || null,
    };
    if (isAdmin && editAdditionalCosts.trim() !== "") {
      const parsedCost = Number(editAdditionalCosts);
      if (!Number.isFinite(parsedCost) || parsedCost < 0) {
        setErrorMsg("Additional costs must be a non-negative number");
        setActionLoading(false);
        return;
      }
      payload.additional_costs = parsedCost;
    } else if (isAdmin) {
      payload.additional_costs = 0;
    }

    try {
      await adminJson<Record<string, unknown>>(apiUrl(`/admin/receipts/${receiptId}`), {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      setEditingHeader(false);
      await fetchReceipt();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : t("Admin.Common.error"));
    } finally {
      setActionLoading(false);
    }
  };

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
      message: `Discard draft ${receipt?.receipt_number ?? ""}? This cannot be undone.`,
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
      setReverseError(err instanceof Error ? err.message : t("Admin.Common.error"));
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="text-center py-12 text-sm text-muted-foreground">
        {t("Admin.Common.loading")}
      </div>
    );
  }
  if (!receipt) {
    if (errorMsg) {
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
              <p className="text-xs opacity-90">{errorMsg}</p>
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

  const isDraft = receipt.status === "draft";
  const isPosted = receipt.status === "posted";
  const missingCostCount = isAdmin ? lines.filter((l) => l.unit_cost == null).length : 0;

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
          {isDraft && isAdmin && (
            <button
              type="button"
              onClick={handlePost}
              disabled={actionLoading || lines.length === 0 || missingCostCount > 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-medium hover:bg-emerald-700 disabled:opacity-50 transition"
            >
              <CheckCircle2 size={16} /> {t("Admin.Receipts.post")}
            </button>
          )}
          {isPosted && isAdmin && (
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

      {isDraft && isAdmin && missingCostCount > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="p-3 text-sm text-amber-800 dark:text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-center gap-2"
        >
          <AlertTriangle size={16} className="shrink-0 text-amber-600" aria-hidden="true" />
          <span>
            {missingCostCount} line(s) are missing a unit cost. Enter a unit cost for every line before posting.
          </span>
        </div>
      )}

      <div className="bg-card border border-border rounded-xl p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-3">
          <div>
            <span className="font-mono text-xs text-muted-foreground">
              {t("Admin.Receipts.receiptNumber")}
            </span>
            <h1 className="text-xl font-bold text-foreground font-mono">{receipt.receipt_number}</h1>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto">
            {isDraft && !editingHeader && (
              <button
                type="button"
                onClick={() => void openHeaderEditor()}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-border text-muted-foreground hover:bg-muted transition"
              >
                <Edit2 size={12} /> {t("Admin.Common.edit")}
              </button>
            )}
            <span
              className={`px-2.5 py-1 text-xs font-semibold rounded-full ${
                isDraft
                  ? "bg-amber-500/10 text-amber-600"
                  : isPosted
                    ? "bg-emerald-500/10 text-emerald-600"
                    : "bg-destructive/10 text-destructive"
              }`}
            >
              {isDraft
                ? t("Admin.Receipts.draftBadge")
                : isPosted
                  ? t("Admin.Receipts.postedBadge")
                  : t("Admin.Receipts.reversedBadge")}
            </span>
          </div>
        </div>

        {editingHeader ? (
          <form onSubmit={handleSaveHeader} className="space-y-3 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor={supplierFieldId} className="block text-xs font-medium text-muted-foreground mb-1">
                  {t("Admin.Receipts.supplier")}
                </label>
                <select
                  id={supplierFieldId}
                  name="supplier_id"
                  value={editSupplierId}
                  onChange={(e) => setEditSupplierId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-background border border-border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value="">{t("Admin.Receipts.selectSupplier")}</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={dateFieldId} className="block text-xs font-medium text-muted-foreground mb-1">
                  {t("Admin.Receipts.postingDate")}
                </label>
                <input
                  id={dateFieldId}
                  name="posting_date"
                  type="date"
                  value={editPostingDate}
                  onChange={(e) => setEditPostingDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-background border border-border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>
              <div>
                <label htmlFor={refFieldId} className="block text-xs font-medium text-muted-foreground mb-1">
                  {t("Admin.Receipts.receiptNumber")} (Ref)
                </label>
                <input
                  id={refFieldId}
                  name="reference_note"
                  type="text"
                  value={editReferenceNote}
                  onChange={(e) => setEditReferenceNote(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-background border border-border rounded-lg font-mono focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>
              {isAdmin && (
                <div>
                  <label htmlFor={costFieldId} className="block text-xs font-medium text-muted-foreground mb-1">
                    {t("Admin.Receipts.additionalCosts")} ({t("Admin.Receipts.currency")})
                  </label>
                  <input
                    id={costFieldId}
                    name="additional_costs"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={editAdditionalCosts}
                    onChange={(e) => setEditAdditionalCosts(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-background border border-border rounded-lg font-mono focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
              )}
            </div>
            <div>
              <label htmlFor={noteFieldId} className="block text-xs font-medium text-muted-foreground mb-1">
                {t("Admin.Receipts.notes")}
              </label>
              <textarea
                id={noteFieldId}
                name="note"
                rows={2}
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-background border border-border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingHeader(false)}
                className="px-3 py-1.5 text-xs rounded-lg border border-border text-muted-foreground hover:bg-muted"
              >
                {t("Admin.Common.cancel")}
              </button>
              <button
                type="submit"
                disabled={actionLoading}
                className="px-3 py-1.5 text-xs rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 font-medium disabled:opacity-50"
              >
                {actionLoading ? t("Admin.Common.saving") : t("Admin.Common.save")}
              </button>
            </div>
          </form>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <div>
              <span className="text-xs text-muted-foreground block">
                {t("Admin.Receipts.supplier")}
              </span>
              <span className="font-medium text-foreground">{receipt.supplier_name ?? "—"}</span>
            </div>
            <div>
              <span className="text-xs text-muted-foreground block">
                {t("Admin.Receipts.postingDate")}
              </span>
              <span className="font-mono text-xs text-foreground">
                {new Date(receipt.posting_date).toLocaleDateString()}
              </span>
            </div>
            {receipt.reference_note && (
              <div>
                <span className="text-xs text-muted-foreground block">Ref</span>
                <span className="font-mono text-xs text-foreground">{receipt.reference_note}</span>
              </div>
            )}
            {receipt.note && (
              <div className="col-span-2 sm:col-span-1">
                <span className="text-xs text-muted-foreground block">
                  {t("Admin.Receipts.notes")}
                </span>
                <span className="text-xs text-muted-foreground">{receipt.note}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {isDraft && (
        <div className="bg-muted/10 border border-border rounded-xl p-4">
          <ReceiptScannerBar isAdmin={isAdmin} disabled={lineBusy} onAddLine={handleAddLine} />
        </div>
      )}

      <ReceiptLinesTable
        lines={lines}
        isDraft={isDraft}
        isAdmin={isAdmin}
        onDeleteLine={handleDeleteLine}
        onUpdateLine={handleUpdateLine}
      />

      {isAdmin && lines.length > 0 && (
        <ReceiptCostSummary lines={lines} additionalCosts={receipt.additional_costs} />
      )}

      <ConfirmDialog
        {...dialogProps}
        confirmLabel={t("Admin.Common.confirm")}
        cancelLabel={t("Admin.Common.cancel")}
      />

      <Dialog open={reverseOpen} onOpenChange={(nextOpen) => { if (!nextOpen && !actionLoading) setReverseOpen(false); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Admin.Receipts.reverse")}</DialogTitle>
            <DialogDescription>{t("Admin.Receipts.confirmReverse")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitReverse} className="space-y-4">
            {reverseError && (
              <div role="alert" className="text-xs text-destructive bg-destructive/10 p-2.5 rounded-lg">
                {reverseError}
              </div>
            )}
            <div className="space-y-1.5">
              <label htmlFor={reverseReasonId} className="block text-xs font-medium text-foreground">
                {t("Admin.Receipts.reversalReason")}
              </label>
              <textarea
                id={reverseReasonId}
                rows={3}
                autoFocus
                required
                value={reverseReason}
                onChange={(e) => {
                  setReverseReason(e.target.value);
                  if (reverseError) setReverseError(null);
                }}
                placeholder={t("Admin.Receipts.reasonPlaceholder")}
                className="w-full px-3 py-2 text-sm bg-background border border-border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary resize-none"
              />
            </div>
            <DialogFooter className="gap-2 sm:gap-2">
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => setReverseOpen(false)}
                className="px-4 py-2 rounded-lg border border-border text-sm font-medium text-muted-foreground hover:bg-muted transition disabled:opacity-50"
              >
                {t("Admin.Common.cancel")}
              </button>
              <button
                type="submit"
                disabled={actionLoading || !reverseReason.trim()}
                className="px-4 py-2 rounded-lg bg-red-500 text-white text-sm font-medium hover:bg-red-600 transition disabled:opacity-50"
              >
                {actionLoading ? t("Admin.Common.saving") : t("Admin.Receipts.reverse")}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
