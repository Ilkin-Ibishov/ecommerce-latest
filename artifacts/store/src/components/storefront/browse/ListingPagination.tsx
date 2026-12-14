import type { ReactNode } from "react";
import { Link } from "wouter";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";

import { fill } from "@/lib/i18n/fill";
/** Page numbers to show: first, last, the current page and its neighbours; null marks a gap. */
export function pageWindow(page: number, total: number, around = 1): Array<number | null> {
  const wanted = new Set([1, total, page - around, page, page + around].filter((p) => p >= 1 && p <= total));
  const sorted = [...wanted].sort((a, b) => a - b);
  const out: Array<number | null> = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push(p - sorted[i - 1] === 2 ? p - 1 : null);
    out.push(p);
  });
  return out;
}

const cell = "d-press flex size-11 items-center justify-center rounded-[10px] text-[15px] font-medium tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Listing footer (Listing board): "24 / 130 göstərilir" with a thin ink progress line, then the page
 * links. Pages stay links, so the address keeps the page and the back button works.
 */
export function ListingPagination({ page, totalPages, count, pageSize, hrefFor }: {
  page: number;
  totalPages: number;
  count: number;
  pageSize: number;
  hrefFor: (page: number) => string;
}) {
  const { t } = useI18n();
  if (totalPages <= 1) return null;
  const shown = Math.min(page * pageSize, count);
  const arrow = (target: number, label: string, icon: ReactNode) =>
    target < 1 || target > totalPages ? (
      <span aria-hidden className={cn(cell, "text-subtle")}>{icon}</span>
    ) : (
      <Link href={hrefFor(target)} aria-label={label} className={cn(cell, "border border-input hover:border-foreground")}>{icon}</Link>
    );

  const numbers = (list: Array<number | null>) =>
    list.map((p, i) =>
      p === null ? (
        <span key={`gap-${i}`} aria-hidden className="w-5 text-center text-subtle">…</span>
      ) : (
        <Link
          key={p}
          href={hrefFor(p)}
          aria-label={fill(t("StoreBrowse.listing.page"), { page: p })}
          aria-current={p === page ? "page" : undefined}
          className={cn(cell, p === page ? "bg-foreground text-background" : "hover:bg-muted")}
        >
          {p}
        </Link>
      ),
    );

  return (
    <div className="mt-12 flex flex-col items-center gap-4 md:mt-16">
      <div className="flex flex-col items-center gap-2.5">
        <span className="text-[13px] text-muted-foreground tabular-nums">{fill(t("StoreBrowse.listing.showing"), { shown, count })}</span>
        <span className="block h-0.5 w-[200px] overflow-hidden rounded-full bg-border">
          <span
            className="block h-full w-full origin-left bg-foreground transition-transform duration-[400ms] ease-(--ease-d) motion-reduce:transition-none"
            style={{ transform: `scaleX(${count ? shown / count : 0})` }}
          />
        </span>
      </div>
      <nav aria-label={t("StoreBrowse.listing.pagination")} className="flex items-center gap-1 sm:gap-1.5">
        {arrow(page - 1, t("StoreBrowse.listing.prevPage"), <ChevronLeft size={18} />)}
        <span className="flex items-center gap-1 sm:hidden">{numbers(pageWindow(page, totalPages, 0))}</span>
        <span className="hidden items-center gap-1.5 sm:flex">{numbers(pageWindow(page, totalPages))}</span>
        {arrow(page + 1, t("StoreBrowse.listing.nextPage"), <ChevronRight size={18} />)}
      </nav>
    </div>
  );
}
