import { Link } from "wouter";
import { Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";

/** "Son axtarışlar" chips (MShopSearch board): grey pills that run the search again. */
export function RecentSearches({ locale, items, onClear, className }: {
  locale: string;
  items: string[];
  onClear: () => void;
  className?: string;
}) {
  const { t } = useI18n();
  if (items.length === 0) return null;
  return (
    <section className={cn("flex flex-col gap-3", className)}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[13px] font-semibold text-muted-foreground">{t("StoreBrowse.search.recentTitle")}</h2>
        <button type="button" onClick={onClear} className="d-link text-[13px] font-medium text-muted-foreground hover:text-foreground">
          {t("StoreBrowse.search.clearRecent")}
        </button>
      </div>
      <ul className="flex flex-wrap gap-2">
        {items.map((term) => (
          <li key={term}>
            <Link
              href={`/${locale}/search?q=${encodeURIComponent(term)}`}
              className="d-press inline-flex h-10 max-w-[260px] items-center gap-2 rounded-full bg-secondary px-3.5 text-sm text-foreground hover:bg-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Clock size={14} aria-hidden className="shrink-0 text-muted-foreground" />
              <span className="truncate">{term}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
