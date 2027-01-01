import { lazy, Suspense, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { SlidersHorizontal, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import type { UnderlineTab } from "@/components/ui/underline-tabs";

const FilterSheetBody = lazy(() => import("./filter-sheet-body"));

export interface FilterGroup {
  label: string;
  items: ReadonlyArray<UnderlineTab>;
  active: string;
}

/** A chosen filter shown under the bar; tapping its × goes to `href` (the same list without it). */
export interface ActiveFilter {
  key: string;
  label: string;
  href: string;
}

/**
 * #943 A2: on a phone, a list's status, day and date filters sit behind one "Filtr" button instead of two rows of
 * chips; what is chosen shows as removable chips next to it. The sheet loads on first open.
 */
export function FilterBar({ groups, active, extra, clearHref }: {
  groups: FilterGroup[];
  active: ActiveFilter[];
  extra?: ReactNode;
  clearHref?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => { setLoaded(true); setOpen(true); }}
        className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-input bg-background px-4 text-sm font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <SlidersHorizontal size={16} aria-hidden="true" />
        {t("Admin.Common.filter")}
        {active.length > 0 && <span className="tabular-nums text-muted-foreground">{active.length}</span>}
      </button>
      {active.map((f) => (
        <Link
          key={f.key}
          href={f.href}
          aria-label={t("Admin.Common.filterRemove").replace("{name}", f.label)}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-ink pl-4 pr-3 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {f.label}
          <X size={16} aria-hidden="true" />
        </Link>
      ))}
      {loaded && (
        <Suspense fallback={null}>
          <FilterSheetBody open={open} onOpenChange={setOpen} groups={groups} extra={extra} clearHref={active.length > 0 ? clearHref : undefined} />
        </Suspense>
      )}
    </div>
  );
}
