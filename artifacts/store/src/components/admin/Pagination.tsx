import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

export interface PaginationProps {
  page: number;
  totalPages: number;
  /** Builds the href for a given page number; preserves wouter <Link> URL behavior. */
  buildHref: (page: number) => string;
  /** Optional localized total count label (e.g. "42 total"). */
  totalLabel?: string;
}

/**
 * Shared admin list pagination. Reproduces the windowed pagination markup used
 * by the admin list pages (UsersPage): a Prev link, up to 7 numbered page
 * links, a Next link, and a "Page X of Y" indicator. Renders nothing when there
 * is a single page or fewer. Uses wouter <Link> so URL behavior matches the
 * existing inline pagination. Design D: quiet text buttons, the current page in ink.
 */
const STEP = "d-press flex h-10 items-center rounded-[10px] px-3 text-sm font-medium text-ink transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11";
export function Pagination({ page, totalPages, buildHref, totalLabel }: PaginationProps) {
  const { t } = useI18n();

  if (totalPages <= 1) return null;

  const clampedPage = Math.max(1, Math.min(page, totalPages));
  const prevPage = Math.max(1, clampedPage - 1);
  const nextPage = Math.min(totalPages, clampedPage + 1);

  const windowSize = Math.min(totalPages, 7);
  const windowStart = totalPages <= 7 ? 1 : Math.max(1, Math.min(clampedPage - 3, totalPages - 6));

  return (
    <nav className="flex flex-wrap items-center justify-center gap-1 pt-4" aria-label={t("Admin.Common.paginationAria")}>
      {clampedPage > 1 && (
        <Link
          href={buildHref(prevPage)}
          aria-label={t("Admin.Common.prevPageAria")}
          className={STEP}
        >
          {t("Admin.Common.prev")}
        </Link>
      )}
      {Array.from({ length: windowSize }, (_, i) => {
        const p = windowStart + i;
        const isCurrent = p === clampedPage;
        return (
          <Link
            key={p}
            href={buildHref(p)}
            aria-label={t("Admin.Common.pageNAria").replace("{page}", String(p))}
            aria-current={isCurrent ? "page" : undefined}
            className={cn(
              "d-press flex size-10 items-center justify-center rounded-[10px] text-sm tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:size-11",
              isCurrent ? "bg-foreground font-semibold text-background" : "text-text-2 hover:bg-muted hover:text-ink",
            )}
          >
            {p}
          </Link>
        );
      })}
      {clampedPage < totalPages && (
        <Link
          href={buildHref(nextPage)}
          aria-label={t("Admin.Common.nextPageAria")}
          className={STEP}
        >
          {t("Admin.Common.next")}
        </Link>
      )}
      <span className="ml-2 text-[13px] text-muted-foreground tabular-nums">
        {t("Admin.Common.pageOf").replace("{page}", String(clampedPage)).replace("{total}", String(totalPages))}
        {totalLabel ? ` · ${totalLabel}` : ""}
      </span>
    </nav>
  );
}
