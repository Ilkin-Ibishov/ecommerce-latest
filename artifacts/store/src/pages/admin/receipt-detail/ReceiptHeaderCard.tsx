import { useId, useState } from "react";
import { Edit2 } from "lucide-react";
import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { NewSupplierButton } from "@/components/admin/NewReceiptModal";
import { SupplierModal } from "@/components/admin/SupplierModal";
import type { ReceiptDetailResponse } from "./types";
import type { ReceiptHeaderEdit } from "./useReceiptHeaderEdit";
import { formatDate, formatDateTime } from "@/lib/format-date";
import { cn } from "@/lib/utils";

import { dButtonVariants } from "@/components/ui/button";
import { controlVariantsD } from "@/components/ui/input";
interface Props {
  receipt: ReceiptDetailResponse;
  isDraft: boolean;
  isPosted: boolean;
  /** #541: editing a draft header needs stock.manage. */
  canEdit: boolean;
  /** #541: additional costs need money.view. */
  seesCost: boolean;
  actionLoading: boolean;
  edit: ReceiptHeaderEdit;
}

export function ReceiptHeaderCard({ receipt, isDraft, isPosted, canEdit, seesCost, actionLoading, edit }: Props) {
  const { t } = useI18n();
  const supplierFieldId = useId();
  const dateFieldId = useId();
  const refFieldId = useId();
  const costFieldId = useId();
  const noteFieldId = useId();
  const [supplierOpen, setSupplierOpen] = useState(false);
  const {
    editingHeader, setEditingHeader, suppliers, suppliersFailed, addSupplier,
    editSupplierId, setEditSupplierId, editPostingDate, setEditPostingDate,
    editReferenceNote, setEditReferenceNote, editNote, setEditNote,
    editAdditionalCosts, setEditAdditionalCosts, openHeaderEditor, handleSaveHeader,
  } = edit;

  const links = ([
    [t("Admin.Receipts.copiedFrom"), receipt.copied_from],
    [t("Admin.Receipts.copyLink"), receipt.copy],
  ] as const).flatMap(([label, linked]) => (linked ? [[label, linked] as const] : []));

  return (
    <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-3">
        <div>
          <span className="font-mono text-xs text-muted-foreground">
            {t("Admin.Receipts.receiptNumber")}
          </span>
          <h1 className="text-xl font-bold text-foreground font-mono">{receipt.receipt_number}</h1>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          {isDraft && canEdit && !editingHeader && (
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
                ? "bg-warning/10 text-warning-text"
                : isPosted
                  ? "bg-success/10 text-success"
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
                className={cn(controlVariantsD(), "w-full")}
              >
                <option value="">{t("Admin.Receipts.selectSupplier")}</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <NewSupplierButton onClick={() => setSupplierOpen(true)} />
              {suppliersFailed && <p role="alert" className="mt-1 text-xs text-destructive">{t("Admin.Receipts.suppliersFailed")}</p>}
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
                className={cn(controlVariantsD(), "w-full")}
              />
            </div>
            <div>
              <label htmlFor={refFieldId} className="block text-xs font-medium text-muted-foreground mb-1">
                {t("Admin.Receipts.reference")}
              </label>
              <input
                id={refFieldId}
                name="reference_note"
                type="text"
                value={editReferenceNote}
                onChange={(e) => setEditReferenceNote(e.target.value)}
                className={cn(controlVariantsD(), "w-full font-mono")}
              />
            </div>
            {seesCost && (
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
                  className={cn(controlVariantsD(), "w-full font-mono")}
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
              className={cn(controlVariantsD(), "w-full")}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingHeader(false)}
              className={cn(dButtonVariants({ variant: "outline" }), "text-muted-foreground")}
            >
              {t("Admin.Common.cancel")}
            </button>
            <button
              type="submit"
              disabled={actionLoading}
              className={dButtonVariants()}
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
          {receipt.posted_at && (
            <div>
              <span className="text-xs text-muted-foreground block">{t("Admin.Receipts.postedBy")}</span>
              {receipt.posted_by_name && <span className="font-medium text-foreground block">{receipt.posted_by_name}</span>}
              <span className="font-mono text-xs text-foreground">{formatDateTime(receipt.posted_at)}</span>
            </div>
          )}
          {receipt.reversed_at && (
            <div>
              <span className="text-xs text-muted-foreground block">{t("Admin.Receipts.reversedBy")}</span>
              {receipt.reversed_by_name && <span className="font-medium text-foreground block">{receipt.reversed_by_name}</span>}
              <span className="font-mono text-xs text-foreground">{formatDateTime(receipt.reversed_at)}</span>
            </div>
          )}
          {receipt.reversal_reason && (
            <div className="col-span-2">
              <span className="text-xs text-muted-foreground block">{t("Admin.Receipts.reversalReason")}</span>
              <span className="text-foreground break-words">{receipt.reversal_reason}</span>
            </div>
          )}
          {links.map(([label, linked]) => (
            <div key={linked.id}>
              <span className="text-xs text-muted-foreground block">{label}</span>
              <Link href={`/admin/receipts/${linked.id}`} className="font-mono text-xs text-foreground underline underline-offset-2 hover:no-underline">
                {linked.receipt_number}
              </Link>
            </div>
          ))}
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
      {editingHeader && (
        <SupplierModal open={supplierOpen} supplier={null} onClose={() => setSupplierOpen(false)} onSaved={addSupplier} />
      )}
    </div>
  );
}
