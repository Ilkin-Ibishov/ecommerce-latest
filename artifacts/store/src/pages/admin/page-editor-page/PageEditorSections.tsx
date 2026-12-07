import type { Dispatch, SetStateAction } from "react";
import { EditorContent, type Editor } from "@tiptap/react";
import { useI18n } from "@/lib/i18n/context";
import { EditorToolbar } from "@/components/admin/page-editor/EditorToolbar";
import { ToggleSwitch } from "@/components/admin/page-editor/ToggleSwitch";
import {
  LOCALES,
  LOCALE_LABELS,
  type Locale,
  type PageTranslation,
} from "./helpers";

export type ValidationErrors = { slug?: string; title?: string };

export function SlugSection({
  slug,
  error,
  onChange,
}: {
  slug: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="bg-card border border-border rounded-xl p-5">
      <label
        htmlFor="page-slug"
        className="block font-semibold text-sm mb-3 text-muted-foreground uppercase tracking-wide"
      >
        {t("Admin.PageEditor.pageSlug")}
      </label>
      <input
        id="page-slug"
        name="slug"
        type="text"
        value={slug}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t("Admin.PageEditor.slugPlaceholder")}
        aria-invalid={error ? "true" : undefined}
        className={`w-full px-3 py-2 rounded-lg border bg-background text-sm font-mono focus:outline-none focus:ring-2 focus:ring-ring ${
          error ? "border-destructive" : "border-border"
        }`}
      />
      {error ? (
        <p className="text-destructive text-xs mt-1">{error}</p>
      ) : (
        <p className="text-xs text-muted-foreground mt-1">
          {t("Admin.PageEditor.slugHint").replace("{slug}", slug || "your-slug")}
        </p>
      )}
    </div>
  );
}

export function NavigationSection({
  showInHeader,
  showInFooter,
  setShowInHeader,
  setShowInFooter,
}: {
  showInHeader: boolean;
  showInFooter: boolean;
  setShowInHeader: Dispatch<SetStateAction<boolean>>;
  setShowInFooter: Dispatch<SetStateAction<boolean>>;
}) {
  const { t } = useI18n();
  return (
    <div className="bg-card border border-border rounded-xl p-5">
      <h2 className="font-semibold text-sm mb-3 text-muted-foreground uppercase tracking-wide">
        {t("Admin.PageEditor.navigationPlacement")}
      </h2>
      <div className="flex gap-6">
        <ToggleSwitch
          label={t("Admin.PageEditor.showInHeader")}
          checked={showInHeader}
          onChange={setShowInHeader}
        />
        <ToggleSwitch
          label={t("Admin.PageEditor.showInFooter")}
          checked={showInFooter}
          onChange={setShowInFooter}
        />
      </div>
    </div>
  );
}

export function LocaleEditorSection({
  activeLocale,
  switchLocale,
  translation,
  titleError,
  onTitleChange,
  editor,
}: {
  activeLocale: Locale;
  switchLocale: (locale: Locale) => void;
  translation: PageTranslation;
  titleError?: string;
  onTitleChange: (value: string) => void;
  editor: Editor;
}) {
  const { t } = useI18n();
  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      <div className="flex border-b border-border" role="tablist">
        {LOCALES.map((locale) => (
          <button
            key={locale}
            type="button"
            role="tab"
            aria-selected={activeLocale === locale}
            onClick={() => switchLocale(locale)}
            className={`flex-1 px-4 py-3 text-sm font-medium transition-colors ${
              activeLocale === locale
                ? "bg-primary/10 text-primary border-b-2 border-primary"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/30"
            }`}
          >
            {LOCALE_LABELS[locale]}
          </button>
        ))}
      </div>

      <div className="p-5 space-y-4">
        {/* Title field */}
        <div className="space-y-1">
          <label htmlFor="page-title" className="block text-sm font-medium">
            {t("Admin.PageEditor.title")}
          </label>
          <input
            id="page-title"
            name="title"
            type="text"
            value={translation.title}
            onChange={(e) => onTitleChange(e.target.value)}
            maxLength={200}
            placeholder={t("Admin.PageEditor.titlePlaceholder")}
            aria-invalid={titleError ? "true" : undefined}
            className={`w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring ${
              titleError ? "border-destructive" : "border-border"
            }`}
          />
          {titleError && <p className="text-destructive text-xs mt-1">{titleError}</p>}
        </div>

        {/* TipTap Editor */}
        <div className="space-y-1">
          <label className="block text-sm font-medium">{t("Admin.PageEditor.content")}</label>
          <div className="border border-border rounded-lg overflow-hidden bg-background">
            <EditorToolbar editor={editor} />
            <EditorContent editor={editor} />
          </div>
        </div>
      </div>
    </div>
  );
}
