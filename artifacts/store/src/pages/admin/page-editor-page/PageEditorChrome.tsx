import { Link } from "wouter";
import { ArrowLeft, Save, Loader2 } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import type { PageData } from "./helpers";

export function PageEditorLoading() {
  return (
    <div className="flex items-center justify-center py-20">
      <Loader2 className="animate-spin text-muted-foreground" size={24} />
    </div>
  );
}

export function PageEditorLoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="text-center py-20 space-y-3 text-muted-foreground">
      <p className="text-destructive font-medium">{message}</p>
      <div className="flex items-center justify-center gap-4">
        <button
          type="button"
          onClick={onRetry}
          className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition"
        >
          {t("Admin.Common.retry")}
        </button>
        <Link href="/admin/pages" className="text-brand underline text-sm">
          {t("Admin.PageEditor.backToPages")}
        </Link>
      </div>
    </div>
  );
}

export function PageEditorNotFound() {
  const { t } = useI18n();
  return (
    <div className="text-center py-20 text-muted-foreground">
      <p>{t("Admin.PageEditor.notFound")}</p>
      <Link href="/admin/pages" className="text-brand underline mt-2 inline-block">
        {t("Admin.PageEditor.backToPages")}
      </Link>
    </div>
  );
}

export function PageEditorHeader({
  page,
  saving,
  onSave,
}: {
  page: PageData | null;
  saving: boolean;
  onSave: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-3">
        <Link
          href="/admin/pages"
          aria-label={t("Admin.PageEditor.backToPages")}
          className="p-2 rounded-lg hover:bg-muted/50 text-muted-foreground hover:text-foreground transition"
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </Link>
        <div>
          <h1 className="text-2xl font-bold">
            {page
              ? t("Admin.PageEditor.editPage").replace("{slug}", page.slug)
              : t("Admin.PageEditor.newPage")}
          </h1>
          {page?.is_system && (
            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-500/10 text-blue-600 border border-blue-500/20 mt-1">
              {t("Admin.PageEditor.systemPage")}
            </span>
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={onSave}
        disabled={saving}
        className={cn(
          "flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition disabled:opacity-50",
          // Phone: the one Save button floats above the bottom nav, because the page text can be many screens long.
          "max-md:fixed max-md:inset-x-4 max-md:bottom-[calc(var(--admin-bottom-nav-h,0px)+0.75rem)] max-md:z-20 max-md:min-h-11 max-md:justify-center max-md:shadow-lg max-md:disabled:bg-muted max-md:disabled:text-muted-foreground max-md:disabled:opacity-100",
        )}
      >
        {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
        {saving ? t("Admin.Common.saving") : t("Admin.Common.save")}
      </button>
    </div>
  );
}
