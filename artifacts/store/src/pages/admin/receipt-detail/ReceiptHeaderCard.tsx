import { useId } from "react";
import { Edit2 } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import type { ReceiptDetailResponse } from "./types";
import type { ReceiptHeaderEdit } from "./useReceiptHeaderEdit";
import { formatDate } from "@/lib/format-date";

interface Props {
  receipt: ReceiptDetailResponse;
  isDraft: boolean;
  isPosted: boolean;
  isAdmin: boolean;
  actionLoading: boolean;
  edit: ReceiptHeaderEdit;
}

export function ReceiptHeaderCard({ receipt, isDraft, isPosted, isAdmin, actionLoading, edit }: Props) {
  const { t } = useI18n();
  const supplierFieldId = useId();
  const dateFieldId = useId();
  const refFieldId = useId();
  const costFieldId = useId();
  const noteFieldId = useId();
  const {
    editingHeader, setEditingHeader, suppliers,
    editSupplierId, setEditSupplierId, editPostingDate, setEditPostingDate,
    editReferenceNote, setEditReferenceNote, editNote, setEditNote,
    editAdditionalCosts, setEditAdditionalCosts, openHeaderEditor, handleSaveHeader,
  } = edit;

  return (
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
              {formatDate(receipt.posting_date)}
            </span>
          </div>
          {receipt.reference_note && (
            <div>
              <span className="text-xs text-muted-foreground block">{t("Admin.Receipts.reference")}</span>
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
  );
}
