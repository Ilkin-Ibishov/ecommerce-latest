import { useState, useEffect, useRef, useId } from "react";
import { X } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";

export interface SupplierItem {
  id: string;
  name: string;
  contact_info: string | null;
  notes: string | null;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

interface SupplierModalProps {
  open: boolean;
  supplier: SupplierItem | null;
  onClose: () => void;
  onSaved: (supplier: SupplierItem) => void;
}

export function SupplierModal({ open, supplier, onClose, onSaved }: SupplierModalProps) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const nameId = useId();
  const contactId = useId();
  const notesId = useId();
  const activeId = useId();

  const [name, setName] = useState("");
  const [contactInfo, setContactInfo] = useState("");
  const [notes, setNotes] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (supplier) {
      setName(supplier.name);
      setContactInfo(supplier.contact_info ?? "");
      setNotes(supplier.notes ?? "");
      setIsActive(supplier.is_active);
    } else {
      setName("");
      setContactInfo("");
      setNotes("");
      setIsActive(true);
    }
    setError(null);
  }, [supplier, open]);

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
    if (!name.trim()) {
      setError(t("Admin.Suppliers.nameRequired"));
      return;
    }
    setSaving(true);
    setError(null);
    const payload = {
      name: name.trim(),
      contact_info: contactInfo.trim() || null,
      notes: notes.trim() || null,
      is_active: isActive,
    };
    try {
      const url = supplier ? `/admin/suppliers/${supplier.id}` : "/admin/suppliers";
      const saved = await adminJson<SupplierItem>(apiUrl(url), {
        method: supplier ? "PATCH" : "POST",
        body: JSON.stringify(payload),
      });
      onSaved(saved);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t("Admin.Suppliers.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto p-0 bg-transparent border-0 max-w-md w-[calc(100%-2rem)] overscroll-contain backdrop:bg-background/80 backdrop:backdrop-blur-sm backdrop:overflow-hidden backdrop:overscroll-contain"
    >
      <div className="bg-card border border-border rounded-xl shadow-xl w-full overflow-hidden">
        <div className="flex items-center justify-between p-4 border-b border-border bg-muted/30">
          <h1 id={titleId} className="text-base font-semibold text-foreground">
            {supplier ? t("Admin.Suppliers.editSupplier") : t("Admin.Suppliers.addSupplier")}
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
            <label htmlFor={nameId} className="block text-xs font-medium text-muted-foreground mb-1">
              {t("Admin.Suppliers.name")} <span aria-hidden="true">*</span>
            </label>
            <input
              id={nameId}
              name="name"
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              className="w-full px-3 py-2 text-sm bg-background border border-border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div>
            <label htmlFor={contactId} className="block text-xs font-medium text-muted-foreground mb-1">
              {t("Admin.Suppliers.phone")} / {t("Admin.Suppliers.contactName")}
            </label>
            <input
              id={contactId}
              name="contact_info"
              type="text"
              value={contactInfo}
              onChange={(e) => setContactInfo(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-background border border-border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div>
            <label htmlFor={notesId} className="block text-xs font-medium text-muted-foreground mb-1">
              {t("Admin.Suppliers.notes")}
            </label>
            <textarea
              id={notesId}
              name="notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-background border border-border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div className="flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              id={activeId}
              name="is_active"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="rounded border-border text-brand focus:ring-primary"
            />
            <label htmlFor={activeId} className="text-xs font-medium cursor-pointer">
              {t("Admin.Suppliers.active")}
            </label>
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
  );
}
