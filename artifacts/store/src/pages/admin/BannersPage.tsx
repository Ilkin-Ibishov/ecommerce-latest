import { useEffect, useId, useState, useRef } from "react";
import { Plus, Pencil, Trash2, Upload, X, ImageIcon, Eye, EyeOff } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { selectAdminBanners } from "@/lib/queries/admin-reads";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n/context";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { useUnsavedChanges } from "@/lib/hooks/useUnsavedChanges";
import imageCompression from "browser-image-compression";

/**
 * Validates banner URLs (`cta_url` / `image_url`): allows empty strings, safe
 * single-slash relative paths (`/products`), or `http(s)://` URLs. Rejects
 * protocol-relative (`//...`) and dangerous schemes (`javascript:`, `data:`, `vbscript:`).
 */
export function isSafeBannerUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (/[\r\n\0]/.test(trimmed)) return false;

  const compact = trimmed.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
  if (compact.startsWith("//") || compact.startsWith("/\\")) return false;

  if (trimmed.startsWith("/")) return true;

  if (!/^https?:\/\//i.test(trimmed)) return false;

  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

interface Banner {
  id: string;
  title: string;
  subtitle: string;
  image_url: string;
  cta_text: string;
  cta_url: string;
  sort_order: number;
  active: boolean;
}

const empty: Omit<Banner, "id"> = {
  title: "", subtitle: "", image_url: "", cta_text: "", cta_url: "",
  sort_order: 0, active: true,
};

interface BannerTextFieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  name?: string;
}

function BannerTextField({ label, value, onChange, placeholder, name }: BannerTextFieldProps) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium mb-1">{label}</label>
      <input
        id={id}
        name={name}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
      />
    </div>
  );
}

export default function BannersPage() {
  const { t, locale } = useI18n();
  const [banners, setBanners] = useState<Banner[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<{ open: boolean; editing: Banner | null }>({ open: false, editing: null });
  const [form, setForm] = useState<Omit<Banner, "id">>(empty);
  const [initialForm, setInitialForm] = useState<Omit<Banner, "id">>(empty);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [pageError, setPageError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const bannerDialogRef = useRef<HTMLDialogElement>(null);
  const bannerTitleId = useId();
  const imageUrlId = useId();
  const sortOrderId = useId();
  const { confirm, dialogProps } = useConfirm();
  const modalDirty = modal.open && JSON.stringify(form) !== JSON.stringify(initialForm);
  const { confirmDiscard, dialogProps: unsavedDialogProps } = useUnsavedChanges(modalDirty);

  const load = async () => {
    try {
      const supabase = createClient();
      const { data, error: loadErr } = await selectAdminBanners(supabase);
      if (loadErr) {
        setPageError(loadErr.message || t("Admin.Common.error"));
        return;
      }
      setPageError("");
      setBanners(data ?? []);
    } catch (e: unknown) {
      setPageError(e instanceof Error ? e.message : t("Admin.Common.error"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const openNew = () => {
    setForm(empty);
    setInitialForm(empty);
    setError("");
    setModal({ open: true, editing: null });
  };

  const openEdit = (b: Banner) => {
    const nextForm = { title: b.title, subtitle: b.subtitle ?? "", image_url: b.image_url ?? "",
      cta_text: b.cta_text ?? "", cta_url: b.cta_url ?? "", sort_order: b.sort_order, active: b.active };
    setForm(nextForm);
    setInitialForm(nextForm);
    setError("");
    setModal({ open: true, editing: b });
  };

  const closeModal = () => { setModal({ open: false, editing: null }); setError(""); };
  const requestCloseModal = () => confirmDiscard(closeModal);

  useEffect(() => {
    const dialog = bannerDialogRef.current;
    if (!dialog) return;
    if (modal.open) {
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") dialog.showModal();
        else dialog.setAttribute("open", "");
      }
    } else if (dialog.open) {
      if (typeof dialog.close === "function") dialog.close();
      else dialog.removeAttribute("open");
    }
  }, [modal.open]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    setUploading(true);
    try {
      const compressed = await imageCompression(file, {
        maxSizeMB: 2, maxWidthOrHeight: 1920, useWebWorker: true,
        fileType: "image/webp", initialQuality: 0.85,
      });
      const webpFile = new File([compressed], file.name.replace(/\.[^.]+$/, ".webp"), { type: "image/webp" });
      const fd = new FormData();
      fd.append("file", webpFile);
      const data = await adminJson<{ url: string }>(apiUrl("/admin/upload"), { method: "POST", body: fd });
      setForm((f) => ({ ...f, image_url: data.url }));
    } catch (e: any) { setError(e.message); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  };

  const handleSave = async () => {
    if (!form.title.trim()) { setError(t("Admin.Banners.titleRequired")); return; }
    if (!isSafeBannerUrl(form.cta_url)) {
      setError(`${t("Admin.Banners.labelCtaUrl")}: /products, https://...`);
      return;
    }
    if (!isSafeBannerUrl(form.image_url)) {
      setError(`${t("Admin.Banners.labelImage")}: /..., https://...`);
      return;
    }
    setSaving(true); setError("");
    const payload = {
      ...form,
      cta_url: form.cta_url.trim(),
      image_url: form.image_url.trim(),
    };
    try {
      if (modal.editing) {
        await adminJson<{ success: boolean }>(apiUrl(`/admin/banners/${modal.editing.id}`), {
          method: "PATCH", body: JSON.stringify(payload),
        });
      } else {
        await adminJson<{ id: string }>(apiUrl("/admin/banners"), {
          method: "POST", body: JSON.stringify(payload),
        });
      }
      closeModal();
      setPageError("");
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t("Admin.Common.error"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (id: string) => {
    confirm({
      title: t("Admin.Banners.deleteBanner"),
      message: t("Admin.Banners.deleteConfirm"),
      destructive: true,
      onConfirm: async () => {
        setDeleting(id);
        setPageError("");
        try {
          await adminJson<{ success: boolean }>(apiUrl(`/admin/banners/${id}`), { method: "DELETE" });
          await load();
        } catch (e: unknown) {
          setPageError(e instanceof Error ? e.message : t("Admin.Common.error"));
        } finally {
          setDeleting(null);
        }
      },
    });
  };

  const toggleActive = async (b: Banner) => {
    setPageError("");
    try {
      await adminJson<{ success: boolean }>(apiUrl(`/admin/banners/${b.id}`), {
        method: "PATCH", body: JSON.stringify({ ...b, active: !b.active }),
      });
      await load();
    } catch (e: unknown) {
      setPageError(e instanceof Error ? e.message : t("Admin.Common.error"));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("Admin.Banners.title")}</h1>
        <button onClick={openNew}
          className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition">
          <Plus size={16} /> {t("Admin.Banners.addBanner")}
        </button>
      </div>
      <p className="text-sm text-muted-foreground">{t("Admin.Banners.description")}</p>

      {pageError && (
        <div role="alert" className="bg-destructive/10 border border-destructive/20 text-destructive text-sm px-4 py-3 rounded-lg flex items-center justify-between gap-4">
          <span>{pageError}</span>
          <div className="flex items-center gap-3 shrink-0">
            <button type="button" onClick={() => void load()} className="text-xs underline">
              {t("Admin.Common.retry")}
            </button>
            <button type="button" onClick={() => setPageError("")} className="text-xs underline">✕</button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="text-muted-foreground text-sm">{t("Admin.Common.loading")}</div>
      ) : pageError && banners.length === 0 ? null : banners.length === 0 ? (
        <div className="text-center py-16 border-2 border-dashed border-border rounded-xl text-muted-foreground">
          <ImageIcon size={40} className="mx-auto mb-3 opacity-30" />
          <p>{t("Admin.Banners.emptyState")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {banners.map((b) => (
            <div key={b.id} className={`bg-card border rounded-xl overflow-hidden flex gap-0 ${b.active ? "border-border" : "border-border/50 opacity-60"}`}>
              <div className="w-32 h-24 shrink-0 bg-muted overflow-hidden">
                {b.image_url ? (
                  <img src={b.image_url} alt={b.title} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-muted-foreground/30">
                    <ImageIcon size={24} />
                  </div>
                )}
              </div>
              <div className="flex-1 px-4 py-3 min-w-0">
                <p className="font-semibold text-sm truncate">{b.title}</p>
                {b.subtitle && <p className="text-xs text-muted-foreground truncate mt-0.5">{b.subtitle}</p>}
                <div className="flex items-center gap-3 mt-1.5 text-xs text-muted-foreground">
                  <span>{t("Admin.Banners.sort")} {b.sort_order}</span>
                  {b.cta_text && <span>{t("Admin.Banners.cta")} "{b.cta_text}"</span>}
                  {b.cta_url && <span className="truncate max-w-[160px]">→ {b.cta_url}</span>}
                </div>
              </div>
              <div className="flex items-center gap-1 px-3 shrink-0">
                <button type="button" onClick={() => toggleActive(b)} title={b.active ? t("Admin.Banners.deactivate") : t("Admin.Banners.activate")}
                  aria-label={b.active ? t("Admin.Banners.deactivate") : t("Admin.Banners.activate")}
                  className="p-2 rounded-lg text-muted-foreground hover:bg-muted transition">
                  {b.active ? <Eye size={15} aria-hidden="true" /> : <EyeOff size={15} aria-hidden="true" />}
                </button>
                <button type="button" onClick={() => openEdit(b)}
                  aria-label={t("Admin.Common.edit")}
                  className="p-2 rounded-lg text-muted-foreground hover:bg-muted transition">
                  <Pencil size={15} aria-hidden="true" />
                </button>
                <button type="button" onClick={() => handleDelete(b.id)} disabled={deleting === b.id}
                  aria-label={t("Admin.Common.delete")}
                  className="p-2 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition disabled:opacity-50">
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal */}
      {modal.open && (
        <dialog
          ref={bannerDialogRef}
          aria-labelledby={bannerTitleId}
          onCancel={(e) => {
            e.preventDefault();
            requestCloseModal();
          }}
          className="m-auto p-0 bg-background text-foreground border border-border rounded-2xl w-[calc(100%-2rem)] max-w-lg shadow-2xl overflow-y-auto max-h-[90vh] backdrop:bg-black/50 backdrop:backdrop-blur-sm overscroll-contain"
        >
          <div className="flex items-center justify-between px-6 py-4 border-b border-border">
            <h2 id={bannerTitleId} className="font-bold text-lg">{modal.editing ? t("Admin.Banners.editBanner") : t("Admin.Banners.newBanner")}</h2>
            <button type="button" onClick={requestCloseModal} aria-label={t("Admin.Common.cancel")} className="p-2 rounded-lg hover:bg-accent transition"><X size={18} aria-hidden="true" /></button>
          </div>
          <div className="p-6 space-y-4">
            {error && <div role="alert" className="bg-destructive/10 text-destructive text-sm px-4 py-3 rounded-lg">{error}</div>}

            {/* Image */}
            <div>
              <label htmlFor={imageUrlId} className="block text-sm font-medium mb-2">{t("Admin.Banners.labelImage")}</label>
              <div className="flex gap-3 items-start">
                <div className="w-28 h-20 rounded-lg overflow-hidden bg-muted border border-border shrink-0">
                  {form.image_url ? (
                    <img src={form.image_url} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-muted-foreground/40">
                      <ImageIcon size={20} aria-hidden="true" />
                    </div>
                  )}
                </div>
                <div className="flex-1 space-y-2">
                  <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-muted/50 text-sm hover:bg-muted transition disabled:opacity-50 w-full">
                    <Upload size={14} aria-hidden="true" /> {uploading ? t("Admin.Banners.uploading") : t("Admin.Banners.uploadImage")}
                  </button>
                  <input id={imageUrlId} type="text" value={form.image_url}
                    onChange={(e) => setForm((f) => ({ ...f, image_url: e.target.value }))}
                    placeholder={t("Admin.Banners.placeholderImageUrl")}
                    className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring" />
                </div>
              </div>
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
            </div>

            <BannerTextField name="title" label={t("Admin.Banners.labelTitle")} value={form.title} onChange={(v) => setForm((f) => ({ ...f, title: v }))} placeholder={t("Admin.Banners.placeholderTitle")} />
            <BannerTextField name="subtitle" label={t("Admin.Banners.labelSubtitle")} value={form.subtitle} onChange={(v) => setForm((f) => ({ ...f, subtitle: v }))} placeholder={t("Admin.Banners.placeholderSubtitle")} />
            <div className="grid grid-cols-2 gap-4">
              <BannerTextField name="cta_text" label={t("Admin.Banners.labelCtaText")} value={form.cta_text} onChange={(v) => setForm((f) => ({ ...f, cta_text: v }))} placeholder={t("Admin.Banners.placeholderCtaText")} />
              <div>
                <BannerTextField name="cta_url" label={t("Admin.Banners.labelCtaUrl")} value={form.cta_url} onChange={(v) => setForm((f) => ({ ...f, cta_url: v }))} placeholder={t("Admin.Banners.placeholderCtaUrl")} />
                {form.cta_url.trim().startsWith("/") && isSafeBannerUrl(form.cta_url) && !/^\/(?:az|ru|en)(?:\/|$)/.test(form.cta_url.trim()) && (
                  <p className="text-xs text-muted-foreground mt-1">
                    → /{locale}{form.cta_url.trim() === "/" ? "" : form.cta_url.trim()}
                  </p>
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4 items-end">
              <div>
                <label htmlFor={sortOrderId} className="block text-sm font-medium mb-1">{t("Admin.Banners.labelSortOrder")}</label>
                <input id={sortOrderId} type="number" min={0} step={1} value={form.sort_order}
                  onChange={(e) => setForm((f) => ({ ...f, sort_order: parseInt(e.target.value) || 0 }))}
                  className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
              </div>
              <label className="flex items-center gap-2 text-sm cursor-pointer pb-2">
                <input type="checkbox" checked={form.active} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))}
                  className="w-4 h-4" />
                {t("Admin.Banners.labelActive")}
              </label>
            </div>
          </div>
          <div className="flex gap-3 px-6 pb-6">
            <button type="button" onClick={handleSave} disabled={saving}
              className="flex-1 py-2.5 bg-primary text-primary-foreground rounded-lg font-medium hover:bg-primary/90 transition disabled:opacity-50">
              {saving ? t("Admin.Common.saving") : modal.editing ? t("Admin.Banners.saveChanges") : t("Admin.Banners.createBanner")}
            </button>
            <button type="button" onClick={requestCloseModal}
              className="px-5 py-2.5 bg-muted/50 text-muted-foreground rounded-lg hover:bg-muted transition text-sm">
              {t("Admin.Common.cancel")}
            </button>
          </div>
        </dialog>
      )}

      <ConfirmDialog {...dialogProps} confirmLabel={t("Admin.Banners.confirmDelete")} cancelLabel={t("Admin.Common.cancel")} />
      <ConfirmDialog {...unsavedDialogProps} />
    </div>
  );
}
