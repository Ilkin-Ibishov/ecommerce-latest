import { useEffect, useId, useState } from "react";
import { X } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { CATEGORY_LANGS, type Translation } from "./category-tree";

export interface CategoryFormState {
  slug: string;
  icon_url: string;
  parent_id: string | null;
  is_active: boolean;
  translations: Translation[];
}

export const EMPTY_CATEGORY_FORM: CategoryFormState = {
  slug: "",
  icon_url: "",
  parent_id: null,
  is_active: true,
  translations: CATEGORY_LANGS.map((lang_code) => ({ lang_code, title: "" })),
};

interface Props {
  form: CategoryFormState;
  setForm: (update: (f: CategoryFormState) => CategoryFormState) => void;
  editing: boolean;
  parentName: string | null;
  error: string | null;
  saving: boolean;
  onSave: () => void;
  onClose: () => void;
}

/** Rule 9: the image is optional and should be an 800×800 px square. A warning only; the owner may still save. */
function useImageSizeWarning(url: string): { width: number; height: number } | null {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    setSize(null);
    const src = url.trim();
    if (!/^https?:\/\//.test(src)) return;
    let live = true;
    const img = new Image();
    img.onload = () => {
      if (!live) return;
      const { naturalWidth: width, naturalHeight: height } = img;
      if (width !== height || width < 800) setSize({ width, height });
    };
    img.src = src;
    return () => { live = false; };
  }, [url]);
  return size;
}

export function CategoryForm({ form, setForm, editing, parentName, error, saving, onSave, onClose }: Props) {
  const { t } = useI18n();
  const activeId = useId();
  const badSize = useImageSizeWarning(form.parent_id ? "" : form.icon_url);
  const setTitle = (lang_code: string, title: string) =>
    setForm((f) => ({ ...f, translations: f.translations.map((tr) => (tr.lang_code === lang_code ? { ...tr, title } : tr)) }));

  return (
    <div className="bg-card border border-border rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">
          {editing ? t("Admin.Common.edit") : parentName ? t("Admin.Categories.newSubcategory") : t("Admin.Categories.newCategory")}
        </h3>
        <button type="button" onClick={onClose} aria-label={t("Admin.Common.cancel")} className="text-muted-foreground hover:text-foreground">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-3 py-2">{error}</p>}
      {parentName && (
        <p className="text-xs text-muted-foreground bg-muted/50 px-3 py-2 rounded-lg">
          📁 {t("Admin.Categories.parentContext")} <strong>{parentName}</strong>
        </p>
      )}
      <div className="grid grid-cols-2 gap-4">
        <Field label={t("Admin.Categories.labelSlug")} value={form.slug} onChange={(v) => setForm((f) => ({ ...f, slug: v }))} placeholder={t("Admin.Categories.placeholderSlug")} />
        {!form.parent_id && (
          <Field label={t("Admin.Categories.labelIconUrl")} value={form.icon_url} onChange={(v) => setForm((f) => ({ ...f, icon_url: v }))} placeholder={t("Admin.Categories.placeholderIconUrl")} />
        )}
      </div>
      {badSize && (
        <p className="text-xs text-amber-600">
          {t("Admin.Categories.imageSizeWarning").replace("{width}", String(badSize.width)).replace("{height}", String(badSize.height))}
        </p>
      )}
      <div className="space-y-3">
        {CATEGORY_LANGS.map((lang) => (
          <Field key={lang} label={t("Admin.Categories.labelTitle").replace("{lang}", lang)}
            value={form.translations.find((tr) => tr.lang_code === lang)?.title ?? ""}
            onChange={(v) => setTitle(lang, v)} placeholder={t("Admin.Categories.placeholderTitle").replace("{lang}", lang)} />
        ))}
      </div>
      <label htmlFor={activeId} className="flex items-center gap-2 text-sm">
        <input id={activeId} type="checkbox" checked={form.is_active} onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))} className="w-4 h-4" />
        {t("Admin.Categories.labelActive")}
      </label>
      <button onClick={onSave} disabled={saving}
        className="px-5 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition disabled:opacity-50">
        {saving ? t("Admin.Common.saving") : t("Admin.Common.save")}
      </button>
    </div>
  );
}

function Field({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-xs text-muted-foreground mb-1">{label}</label>
      <input id={id} type="text" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
    </div>
  );
}
