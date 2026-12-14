import { useId, useState } from "react";
import { adminFetch } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n/context";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { BrandEntry } from "./types";
import { dBtnPrimary } from "@/components/admin/stock-ui/d-styles";
import { cn } from "@/lib/utils";

export function useBrandEditor(refresh: () => void) {
  const { t } = useI18n();
  const [editModal, setEditModal] = useState<{ open: boolean; brand: BrandEntry | null }>({
    open: false,
    brand: null,
  });
  const [editForm, setEditForm] = useState({ name: "", logo_url: "" });
  const [editSaving, setEditSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; logo_url?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const brandNameId = useId();
  const brandNameErrorId = useId();
  const brandLogoId = useId();
  const brandLogoErrorId = useId();
  const handleEdit = (brand: BrandEntry) => {
    setEditForm({ name: brand.name, logo_url: brand.logo_url });
    setFieldErrors({});
    setFormError(null);
    setEditModal({ open: true, brand });
  };

  const validateForm = (): boolean => {
    const errors: { name?: string; logo_url?: string } = {};
    const trimmedName = editForm.name.trim();
    if (!trimmedName || trimmedName.length < 1 || trimmedName.length > 100) {
      errors.name = t("Admin.Brands.nameRequired");
    }
    const trimmedUrl = editForm.logo_url.trim();
    if (!trimmedUrl || (!trimmedUrl.startsWith("data:image/svg+xml") && !trimmedUrl.startsWith("https://"))) {
      errors.logo_url = t("Admin.Brands.invalidUrl");
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleEditSave = async () => {
    if (!validateForm()) return;
    setEditSaving(true);
    setFieldErrors({});
    setFormError(null);
    try {
      let res: Response;
      if (editModal.brand) {
        res = await adminFetch(apiUrl(`/admin/brands/${editModal.brand.id}`), {
          method: "PATCH",
          body: JSON.stringify(editForm),
        });
      } else {
        res = await adminFetch(apiUrl("/admin/brands"), {
          method: "POST",
          body: JSON.stringify(editForm),
        });
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (res.status === 409) {
          setFieldErrors({ name: t("Admin.Brands.nameExists") });
        } else if (res.status === 400) {
          const msg = typeof data.error === "string" ? data.error : "";
          if (msg.toLowerCase().includes("logo") || msg.toLowerCase().includes("url")) {
            setFieldErrors({ logo_url: t("Admin.Brands.invalidUrl") });
          } else if (msg.toLowerCase().includes("name")) {
            setFieldErrors({ name: msg });
          } else {
            setFormError(msg || t("Admin.Brands.saveFailed"));
          }
        } else {
          setFormError(t("Admin.Brands.saveFailed"));
        }
        return;
      }
      setEditModal({ open: false, brand: null });
      refresh();
    } catch {
      setFormError(t("Admin.Brands.saveFailed"));
    } finally {
      setEditSaving(false);
    }
  };

  const openNew = () => {
      setEditForm({ name: "", logo_url: "" });
      setFieldErrors({});
      setFormError(null);
      setEditModal({ open: true, brand: null });
  };

  return {
    editModal, setEditModal, editForm, setEditForm, editSaving, fieldErrors, setFieldErrors,
    formError, setFormError, brandNameId, brandNameErrorId, brandLogoId, brandLogoErrorId,
    handleEdit, handleEditSave, openNew,
  };
}

export type BrandEditor = ReturnType<typeof useBrandEditor>;

export function BrandEditDialog({ editor }: { editor: BrandEditor }) {
  const { t } = useI18n();
  const {
    editModal, setEditModal, editForm, setEditForm, editSaving, fieldErrors, setFieldErrors,
    formError, setFormError, brandNameId, brandNameErrorId, brandLogoId, brandLogoErrorId, handleEditSave,
  } = editor;
  return (
      <Dialog open={editModal.open} onOpenChange={(nextOpen) => { if (!nextOpen) setEditModal({ open: false, brand: null }); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editModal.brand ? t("Admin.Brands.edit") : t("Admin.Brands.addBrand")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {formError && (
              <div role="alert" className="bg-destructive/10 border border-destructive/20 text-destructive text-xs px-3 py-2 rounded-lg">
                {formError}
              </div>
            )}
            <div>
              <label htmlFor={brandNameId} className="block text-sm font-medium mb-1">
                {t("Admin.Brands.brandName")}
              </label>
              <input
                id={brandNameId}
                type="text"
                value={editForm.name}
                aria-invalid={Boolean(fieldErrors.name)}
                aria-describedby={fieldErrors.name ? brandNameErrorId : undefined}
                onChange={(e) => {
                  setEditForm((f) => ({ ...f, name: e.target.value }));
                  setFieldErrors((errs) => ({ ...errs, name: undefined }));
                  setFormError(null);
                }}
                className={`w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring ${
                  fieldErrors.name ? "border-destructive" : "border-border"
                }`}
                placeholder={t("Admin.Brands.brandName")}
              />
              {fieldErrors.name && (
                <p id={brandNameErrorId} className="text-destructive text-xs mt-1">{fieldErrors.name}</p>
              )}
            </div>
            <div>
              <label htmlFor={brandLogoId} className="block text-sm font-medium mb-1">
                {t("Admin.Brands.logoUrl")}
              </label>
              <input
                id={brandLogoId}
                type="text"
                value={editForm.logo_url}
                aria-invalid={Boolean(fieldErrors.logo_url)}
                aria-describedby={fieldErrors.logo_url ? brandLogoErrorId : undefined}
                onChange={(e) => {
                  setEditForm((f) => ({ ...f, logo_url: e.target.value }));
                  setFieldErrors((errs) => ({ ...errs, logo_url: undefined }));
                  setFormError(null);
                }}
                className={`w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring ${
                  fieldErrors.logo_url ? "border-destructive" : "border-border"
                }`}
                placeholder={t("Admin.Brands.logoUrl")}
              />
              {fieldErrors.logo_url && (
                <p id={brandLogoErrorId} className="text-destructive text-xs mt-1">{fieldErrors.logo_url}</p>
              )}
            </div>
          </div>
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={handleEditSave}
              disabled={editSaving}
              className={cn(dBtnPrimary, "flex-1")}
            >
              {editSaving ? t("Admin.Brands.save") + "..." : t("Admin.Brands.save")}
            </button>
            <button
              type="button"
              onClick={() => setEditModal({ open: false, brand: null })}
              className="px-5 py-2.5 bg-muted/50 text-muted-foreground rounded-lg hover:bg-muted transition text-sm"
            >
              {t("Admin.Brands.cancel")}
            </button>
          </div>
        </DialogContent>
      </Dialog>
  );
}
