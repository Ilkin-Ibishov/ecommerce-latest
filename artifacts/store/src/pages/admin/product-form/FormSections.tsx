import { Plus, Trash2, GripVertical } from "lucide-react";
import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { cn, getTranslatedField } from "@/lib/utils";
import { DPanel } from "@/components/admin/stock-ui/DPanel";
import { F } from "./fields";
import { LANGS } from "./constants";
import type { FormFieldErrors, SpecRow } from "./constants";

import { dButtonVariants } from "@/components/ui/button";
import { controlVariantsD } from "@/components/ui/input";
import { D_LABEL } from "@/lib/design/d-classes";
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
  const index = Math.max(0, LANGS.indexOf(activeLang));
  return (
    <DPanel
      title={t("Admin.ProductForm.translations")}
      action={
        <div role="group" aria-label={t("Admin.StockUi.productForm.language")} className="relative grid grid-cols-3 rounded-[10px] bg-secondary p-[3px]">
          <span
            aria-hidden="true"
            className="absolute inset-y-[3px] left-[3px] w-[calc((100%-6px)/3)] rounded-lg bg-background shadow-sm transition-transform duration-[260ms] ease-d motion-reduce:transition-none"
            style={{ transform: `translateX(${index * 100}%)` }}
          />
          {LANGS.map((l) => {
            const filled = translations.find((tr) => tr.lang_code === l)?.title.trim();
            return (
              <button
                key={l}
                type="button"
                aria-pressed={activeLang === l}
                onClick={() => setActiveLang(l)}
                className={cn(
                  "relative flex min-h-9 min-w-14 items-center justify-center gap-1.5 rounded-lg px-2 text-[13px] uppercase transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  activeLang === l ? "font-semibold text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {l}
                <span aria-hidden="true" className={cn("size-1.5 rounded-full", filled ? "bg-success" : "bg-warning")} />
              </button>
            );
          })}
        </div>
      }
    >
      <div key={activeLang} className="d-fade space-y-4">
        <F id={`${formIdPrefix}-title`} label={t("Admin.ProductForm.labelTitle")} value={currentT.title} onChange={(v) => { setTranslationField(activeLang, "title", v); clearTitleError(); }} placeholder={t("Admin.ProductForm.placeholderTitle").replace("{lang}", activeLang)} error={fieldErrors.title} />
        <div>
          <label htmlFor={`${formIdPrefix}-desc`} className={D_LABEL}>{t("Admin.ProductForm.labelDescription")}</label>
          <textarea id={`${formIdPrefix}-desc`} value={currentT.description} onChange={(e) => setTranslationField(activeLang, "description", e.target.value)}
            rows={5} placeholder={t("Admin.ProductForm.placeholderDescription").replace("{lang}", activeLang)}
            className={cn(controlVariantsD(), "min-h-28 resize-y py-2.5 leading-relaxed")} />
        </div>
        {activeLang !== "az" && !currentT.title.trim() && (
          <p className="text-[13px] text-warning">{t("Admin.StockUi.productForm.emptyLanguage")}</p>
        )}
      </div>
    </DPanel>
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
    <DPanel
      title={t("Admin.ProductForm.technicalSpecs")}
      action={
        <button type="button" onClick={addSpec} className={dButtonVariants({ variant: "ghost" })}>
          <Plus aria-hidden="true" /> {t("Admin.ProductForm.addRow")}
        </button>
      }
    >
      {specs.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("Admin.ProductForm.emptySpecs")}</p>
      ) : (
        <div className="space-y-2">
          {specs.map((spec, i) => (
            <div key={i} className="d-rise flex items-center gap-2">
              <GripVertical size={16} aria-hidden="true" className="hidden shrink-0 text-subtle sm:block" />
              <input
                type="text" value={spec.key} placeholder={t("Admin.ProductForm.placeholderSpecKey")}
                aria-label={t("Admin.ProductForm.placeholderSpecKey")}
                onChange={(e) => setSpecField(i, "key", e.target.value)}
                className={cn(controlVariantsD(), "min-w-0 flex-1")} />
              <input
                type="text" value={spec.value} placeholder={t("Admin.ProductForm.placeholderSpecValue")}
                aria-label={t("Admin.ProductForm.placeholderSpecValue")}
                onChange={(e) => setSpecField(i, "value", e.target.value)}
                className={cn(controlVariantsD(), "min-w-0 flex-1")} />
              <button type="button" onClick={() => removeSpec(i)} aria-label={t("Admin.Common.delete")} className={dButtonVariants({ variant: "quietDanger", size: "iconRow" })}>
                <Trash2 size={15} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </DPanel>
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
    <DPanel
      id={`${formIdPrefix}-category`}
      tabIndex={-1}
      title={t("Admin.ProductForm.category")}
      description={t("Admin.StockUi.productForm.categoryHint")}
      className="focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {error && <p role="alert" className="d-fade mb-3 text-sm text-destructive">{error}</p>}
      {allCategories.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {t("Admin.ProductForm.noCategories")}{" "}
          <Link href="/admin/categories" className="font-medium text-foreground underline underline-offset-2 hover:no-underline">{t("Admin.ProductForm.addCategory")}</Link>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {allCategories.map((cat) => {
          const own = getTranslatedField(cat.category_translations, locale, "title", cat.slug);
          const title = cat.parent_translations
            ? `${getTranslatedField(cat.parent_translations, locale, "title", cat.parent_slug ?? "")} > ${own}`
            : own;
          const checked = categoryIds.includes(cat.id);
          return (
            <label
              key={cat.id}
              className={cn(
                "d-press inline-flex min-h-10 cursor-pointer items-center rounded-full border px-3.5 text-sm",
                "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2",
                checked ? "border-foreground bg-foreground font-medium text-background" : "border-input bg-background text-foreground hover:border-foreground/40",
              )}
            >
              {/* S12b: one category per product. */}
              <input type="radio" name="product-category" checked={checked}
                onChange={() => setCategoryIds(() => [cat.id])}
                className="sr-only" />
              {title}
            </label>
          );
        })}
      </div>
    </DPanel>
  );
}
