import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

/** "X silindi · Geri qaytar" (TILL-1). It sticks above the bottom edge, so a long receipt or a phone never hides it. */
export function RemovedLineBar({ title, disabled, onRestore }: {
  title: string | null; // the product just removed; null while there is nothing to put back
  disabled: boolean;
  onRestore: () => void;
}) {
  const { t } = useI18n();
  const [before, after = ""] = t("Admin.Counter.lineRemoved").split("{product}");
  return (
    <div className={cn(title !== null && "sticky bottom-[calc(var(--admin-bottom-nav-h,0px)+4.5rem)] z-[5] flex min-h-12 items-center justify-between gap-3 border-t border-border bg-card pt-2 text-sm text-muted-foreground lg:bottom-0 lg:pb-2")}>
      {/* Always rendered so a screen reader hears the text change, not a node appear. Only the name is cut, never the verb. */}
      <p aria-live="polite" className={title !== null ? "flex min-w-0 whitespace-pre" : "sr-only"}>
        {title !== null && <>{before}<span className="truncate">{title}</span>{after}</>}
      </p>
      {title !== null && (
        <button type="button" disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onRestore}
          className="d-press min-h-11 shrink-0 rounded-[8px] px-3 font-semibold text-ink hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
          {t("Admin.Counter.lineRestore")}
        </button>
      )}
    </div>
  );
}
