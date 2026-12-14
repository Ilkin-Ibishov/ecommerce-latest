import { Plus, Trash2, GripVertical } from "lucide-react";
import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { getTranslatedField } from "@/lib/utils";
import { F } from "./fields";
import { LANGS, LANG_LABELS } from "./constants";
import type { FormFieldErrors, SpecRow } from "./constants";

interface TranslationsProps {
  formIdPrefix: string;
  activeLang: string;
  setActiveLang: (l: string) => void;
  translations: { lang_code: string; title: string; description: string }[];
  setTranslationField: (lang: string, field: "title" | "description", value: string) => void;
  fieldErrors: FormFieldErrors;
  clearTitleError: () => void;
}

export function TranslationsSection({
  formIdPrefix, activeLang, setActiveLang, translations, setTranslationField, fieldErrors, clearTitleError,
}: TranslationsProps) {
  const { t } = useI18n();
  const currentT = translations.find((t) => t.lang_code === activeLang)!;
  return (
    <div className="bg-card border border-border rounded-xl p-5 space-y-4">
      <h2 className="font-semibold">{t("Admin.ProductForm.translations")}</h2>
      <div className="flex gap-2">
        {LANGS.map((l) => (
          <button key={l} onClick={() => setActiveLang(l)}
            className={`px-3 py-1.5 rounded-lg text-sm transition ${activeLang === l ? "bg-primary text-primary-foreground" : "bg-muted/50 text-muted-foreground hover:bg-muted"}`}>
            {LANG_LABELS[l]}
          </button>
        ))}
      </div>
      <F id={`${formIdPrefix}-title`} label={t("Admin.ProductForm.labelTitle")} value={currentT.title} onChange={(v) => { setTranslationField(activeLang, "title", v); clearTitleError(); }} placeholder={t("Admin.ProductForm.placeholderTitle").replace("{lang}", activeLang)} error={fieldErrors.title} />
      <div>
        <label htmlFor={`${formIdPrefix}-desc`} className="block text-sm font-medium mb-1">{t("Admin.ProductForm.labelDescription")}</label>
        <textarea id={`${formIdPrefix}-desc`} value={currentT.description} onChange={(e) => setTranslationField(activeLang, "description", e.target.value)}
          rows={4} placeholder={t("Admin.ProductForm.placeholderDescription").replace("{lang}", activeLang)}
          className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-none" />
      </div>
    </div>
  );
}

interface SpecsProps {
  specs: SpecRow[];
  addSpec: () => void;
  removeSpec: (i: number) => void;
  setSpecField: (i: number, field: "key" | "value", val: string) => void;
}

export function SpecsSection({ specs, addSpec, removeSpec, setSpecField }: SpecsProps) {
  const { t } = useI18n();
  return (
    <div className="bg-card border border-border rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">{t("Admin.ProductForm.technicalSpecs")}</h2>
        <button onClick={addSpec}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 text-brand text-sm hover:bg-primary/20 transition">
          <Plus size={14} /> {t("Admin.ProductForm.addRow")}
        </button>
      </div>
      {specs.length === 0 ? (
        <p className="text-sm text-muted-foreground italic">{t("Admin.ProductForm.emptySpecs")}</p>
      ) : (
        <div className="space-y-2">
          {specs.map((spec, i) => (
            <div key={i} className="flex items-center gap-2">
              <GripVertical size={16} className="text-muted-foreground/40 shrink-0" />
              <input
                type="text" value={spec.key} placeholder={t("Admin.ProductForm.placeholderSpecKey")}
                aria-label={t("Admin.ProductForm.placeholderSpecKey")}
                onChange={(e) => setSpecField(i, "key", e.target.value)}
                className="flex-1 px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
              <input
                type="text" value={spec.value} placeholder={t("Admin.ProductForm.placeholderSpecValue")}
                aria-label={t("Admin.ProductForm.placeholderSpecValue")}
                onChange={(e) => setSpecField(i, "value", e.target.value)}
                className="flex-1 px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
              <button type="button" onClick={() => removeSpec(i)} aria-label={t("Admin.Common.delete")}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition shrink-0">
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface CategoriesProps {
  allCategories: any[];
  categoryIds: string[];
  setCategoryIds: (updater: (prev: string[]) => string[]) => void;
  formIdPrefix: string;
  error?: string;
}

export function CategoriesSection({ allCategories, categoryIds, setCategoryIds, formIdPrefix, error }: CategoriesProps) {
  const { t, locale } = useI18n();
  return (
    <div id={`${formIdPrefix}-category`} tabIndex={-1} className="bg-card border border-border rounded-xl p-5 space-y-4">
      <h2 className="font-semibold">{t("Admin.ProductForm.category")}</h2>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {allCategories.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {t("Admin.ProductForm.noCategories")}{" "}
          <Link href="/admin/categories" className="text-primary underline">{t("Admin.ProductForm.addCategory")}</Link>
        </p>
      )}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {allCategories.map((cat) => {
          const own = getTranslatedField(cat.category_translations, locale, "title", cat.slug);
          const title = cat.parent_translations
            ? `${getTranslatedField(cat.parent_translations, locale, "title", cat.parent_slug ?? "")} > ${own}`
            : own;
          const checked = categoryIds.includes(cat.id);
          return (
            <label key={cat.id} className="flex items-center gap-2 text-sm cursor-pointer">
              {/* S12b: one category per product. */}
              <input type="radio" name="product-category" checked={checked}
                onChange={() => setCategoryIds(() => [cat.id])}
                className="w-4 h-4" />
              {title}
            </label>
          );
        })}
      </div>
    </div>
  );
}
