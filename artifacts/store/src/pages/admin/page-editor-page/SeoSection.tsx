import { useI18n } from "@/lib/i18n/context";
import type { PageTranslation } from "./helpers";

export function SeoSection({
  translation,
  updateField,
}: {
  translation: PageTranslation;
  updateField: (field: keyof PageTranslation, value: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="bg-card border border-border rounded-xl p-5 space-y-4">
      <h2 className="font-semibold text-sm text-muted-foreground uppercase tracking-wide">
        {t("Admin.PageEditor.seo")}
      </h2>

      <div className="space-y-1">
        <label htmlFor="page-meta-title" className="block text-sm font-medium">
          {t("Admin.PageEditor.metaTitle")}
        </label>
        <input
          id="page-meta-title"
          name="meta_title"
          type="text"
          value={translation.meta_title}
          onChange={(e) => updateField("meta_title", e.target.value)}
          maxLength={160}
          placeholder={t("Admin.PageEditor.metaTitlePlaceholder")}
          className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <p className="text-xs text-muted-foreground">
          {t("Admin.PageEditor.metaTitleCount").replace("{count}", String(translation.meta_title.length))}
        </p>
      </div>

      <div className="space-y-1">
        <label htmlFor="page-meta-description" className="block text-sm font-medium">
          {t("Admin.PageEditor.metaDescription")}
        </label>
        <textarea
          id="page-meta-description"
          name="meta_description"
          value={translation.meta_description}
          onChange={(e) => updateField("meta_description", e.target.value)}
          maxLength={500}
          rows={3}
          placeholder={t("Admin.PageEditor.metaDescPlaceholder")}
          className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-none"
        />
        <p className="text-xs text-muted-foreground">
          {t("Admin.PageEditor.metaDescCount").replace("{count}", String(translation.meta_description.length))}
        </p>
      </div>
    </div>
  );
}
