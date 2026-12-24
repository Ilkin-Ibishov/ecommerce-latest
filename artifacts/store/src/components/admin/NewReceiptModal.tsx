import { useState, useEffect, useRef, useId } from "react";
import { Plus, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { SupplierModal, type SupplierItem } from "./SupplierModal";

/** Under a supplier field, for whoever may edit the receipt (stock.manage opens both). */
export function NewSupplierButton({ onClick }: { onClick: () => void }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-1 inline-flex min-h-10 items-center gap-1 text-xs font-medium text-foreground underline-offset-2 hover:underline sm:min-h-8"
    >
      <Plus size={13} aria-hidden="true" /> {t("Admin.Suppliers.addSupplier")}
    </button>
  );
}

interface CreatedReceiptResponse {
  id: string;
  receipt_number: string;
}

interface NewReceiptPayload {
  supplier_id: string;
  posting_date?: string;
  reference_note?: string;
  note?: string;
  additional_costs?: number;
}

interface NewReceiptModalProps {
  open: boolean;
  /** #541: additional costs need money.view. */
  seesCost: boolean;
  onClose: () => void;
  onCreated: (receiptId: string) => void;
}

export function NewReceiptModal({ open, seesCost, onClose, onCreated }: NewReceiptModalProps) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const supplierFieldId = useId();
  const referenceFieldId = useId();
  const postingDateFieldId = useId();
  const additionalCostsFieldId = useId();
  const noteFieldId = useId();

  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [supplierId, setSupplierId] = useState("");
  const [referenceNote, setReferenceNote] = useState("");
  const [postingDate, setPostingDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [note, setNote] = useState("");
  const [additionalCosts, setAdditionalCosts] = useState("");
  const [saving, setSaving] = useState(false);
  const [supplierOpen, setSupplierOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let activeRequest = true;
    adminJson<SupplierItem[] | { items?: SupplierItem[] }>(apiUrl("/admin/suppliers?limit=200&active=true"))
      .then((res) => {
        if (!activeRequest) return;
        const list = Array.isArray(res) ? res : (res?.items ?? []);
        const active = list.filter((s) => s.is_active);
        setSuppliers(active);
        // Only a single supplier is picked for the user: with more, a wrong first one went unnoticed.
        setSupplierId((prev) => prev || (active.length === 1 ? active[0].id : ""));
      })
      .catch((err: unknown) => {
        if (!activeRequest) return;
        setError(err instanceof Error ? err.message : t("Admin.Receipts.suppliersFailed"));
      });
    setReferenceNote("");
    setPostingDate(new Date().toISOString().split("T")[0]);
    setNote("");
    setAdditionalCosts("");
    setError(null);
    return () => {
      activeRequest = false;
    };
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }
    } else if (dialog.open) {
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierId) {
      setError(t("Admin.Receipts.supplierRequired"));
      return;
    }

    const payload: NewReceiptPayload = {
      supplier_id: supplierId,
      posting_date: postingDate ? `${postingDate}T12:00:00Z` : undefined,
      reference_note: referenceNote.trim() || undefined,
      note: note.trim() || undefined,
    };

    if (seesCost && additionalCosts.trim() !== "") {
      const parsedCost = Number(additionalCosts);
      if (!Number.isFinite(parsedCost) || parsedCost < 0) {
        setError(t("Admin.Receipts.costsNonNegative"));
        return;
      }
      payload.additional_costs = parsedCost;
    }

    setSaving(true);
    setError(null);

    try {
      const res = await adminJson<CreatedReceiptResponse>(apiUrl("/admin/receipts"), {
        method: "POST",
        body: JSON.stringify(payload),
      });
      onCreated(res.id);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t("Admin.Receipts.createFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto p-0 bg-transparent border-0 max-w-md w-[calc(100%-2rem)] overscroll-contain backdrop:bg-background/80 backdrop:backdrop-blur-sm backdrop:overflow-hidden backdrop:overscroll-contain"
    >
      <div className="bg-card border border-border rounded-xl shadow-xl w-full overflow-hidden">
        <div className="flex items-center justify-between p-4 border-b border-border bg-muted/30">
          <h1 id={titleId} className="text-base font-semibold text-foreground">
            {t("Admin.Receipts.newReceipt")}
          </h1>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Admin.Common.cancel")}
            className="p-1 rounded text-muted-foreground hover:bg-muted transition"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3">
          {error && (
            <div role="alert" aria-live="polite" className="text-xs text-destructive bg-destructive/10 p-2 rounded">
              {error}
            </div>
          )}

          <div>
            <label htmlFor={supplierFieldId} className="block text-xs font-medium text-muted-foreground mb-1">
              {t("Admin.Receipts.supplier")} <span aria-hidden="true">*</span>
            </label>
            <select
              id={supplierFieldId}
              name="supplier_id"
              autoFocus
              value={supplierId}
              onChange={(e) => {
                setSupplierId(e.target.value);
                if (error) setError(null);
              }}
              required
              className="w-full px-3 py-2 text-sm bg-background border border-border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="">{t("Admin.Receipts.selectSupplier")}</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <NewSupplierButton onClick={() => setSupplierOpen(true)} />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor={referenceFieldId} className="block text-xs font-medium text-muted-foreground mb-1">
                {t("Admin.Receipts.reference")}
              </label>
              <input
                id={referenceFieldId}
                name="reference_note"
                type="text"
                value={referenceNote}
                onChange={(e) => setReferenceNote(e.target.value)}
                placeholder="INV-001"
                className="w-full px-3 py-2 text-sm bg-background border border-border rounded-lg font-mono focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label htmlFor={postingDateFieldId} className="block text-xs font-medium text-muted-foreground mb-1">
                {t("Admin.Receipts.postingDate")}
              </label>
              <input
                id={postingDateFieldId}
                name="posting_date"
                type="date"
                value={postingDate}
                onChange={(e) => setPostingDate(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-background border border-border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          </div>

          {seesCost && (
            <div>
              <label htmlFor={additionalCostsFieldId} className="block text-xs font-medium text-muted-foreground mb-1">
                {t("Admin.Receipts.additionalCosts")} ({t("Admin.Receipts.currency")})
              </label>
              <input
                id={additionalCostsFieldId}
                name="additional_costs"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={additionalCosts}
                onChange={(e) => {
                  setAdditionalCosts(e.target.value);
                  if (error) setError(null);
                }}
                className="w-full px-3 py-2 text-sm bg-background border border-border rounded-lg font-mono focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          )}

          <div>
            <label htmlFor={noteFieldId} className="block text-xs font-medium text-muted-foreground mb-1">
              {t("Admin.Receipts.notes")}
            </label>
            <textarea
              id={noteFieldId}
              name="note"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-background border border-border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs rounded-lg border border-border text-muted-foreground hover:bg-muted"
            >
              {t("Admin.Common.cancel")}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-3 py-1.5 text-xs rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 font-medium disabled:opacity-50"
            >
              {saving ? t("Admin.Common.saving") : t("Admin.Common.save")}
            </button>
          </div>
        </form>
      </div>
    </dialog>
    {/* Beside the form, not in it: a form cannot hold another, and Esc must close only the upper window. */}
    <SupplierModal
      open={supplierOpen}
      supplier={null}
      onClose={() => setSupplierOpen(false)}
      onSaved={(saved) => {
        if (!saved.is_active) return;
        setSuppliers((all) => [...all, saved]);
        setSupplierId(saved.id);
        setError(null);
      }}
    />
    </>
  );
}
