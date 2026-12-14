import { useState } from "react";
import { Link } from "wouter";
import { Check, ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { UnderlineTabs } from "@/components/ui/underline-tabs";
import { BottomSheet } from "@/components/ui/bottom-sheet";

import { fill } from "@/lib/i18n/fill";
/** The listing sort values the products and category reads accept. */
export const LISTING_SORTS = ["sort_order", "price_asc", "price_desc", "newest"] as const;

const SHORT_LABEL: Record<string, string> = {
  sort_order: "StoreBrowse.listing.sortRecommended",
  price_asc: "StoreBrowse.listing.sortCheap",
  price_desc: "StoreBrowse.listing.sortExpensive",
  newest: "StoreBrowse.listing.sortNewest",
};

function useSortLabels() {
  const { t } = useI18n();
  return (value: string) => t(SHORT_LABEL[value] ?? SHORT_LABEL.sort_order);
}

/** Tablet and desktop: the sort choices as a tab row with a sliding underline. */
export function SortTabs({ value, hrefFor, className }: { value: string; hrefFor: (sort: string) => string; className?: string }) {
  const { t } = useI18n();
  const label = useSortLabels();
  const active = (LISTING_SORTS as readonly string[]).includes(value) ? value : "sort_order";
  return (
    <UnderlineTabs
      size="spaced"
      className={className}
      ariaLabel={t("StoreBrowse.listing.sortAria")}
      active={active}
      items={LISTING_SORTS.map((s) => ({ key: s, label: label(s), href: hrefFor(s) }))}
    />
  );
}

/** Phone: one button that opens the sort choices in a bottom sheet (MShopListing board). */
export function SortSheetButton({ value, hrefFor, className }: { value: string; hrefFor: (sort: string) => string; className?: string }) {
  const { t } = useI18n();
  const label = useSortLabels();
  const [open, setOpen] = useState(false);
  const active = (LISTING_SORTS as readonly string[]).includes(value) ? value : "sort_order";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className={cn(
          "d-press flex h-11 min-w-0 items-center justify-center gap-2 rounded-[10px] border border-input bg-background px-3 text-sm font-semibold",
          "hover:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          className,
        )}
      >
        <ArrowUpDown size={16} aria-hidden className="shrink-0" />
        <span className="truncate">{fill(t("StoreBrowse.listing.sortButton"), { label: label(active) })}</span>
      </button>
      <BottomSheet open={open} onOpenChange={setOpen} title={t("StoreBrowse.listing.sortLabel")}>
        <ul className="flex flex-col">
          {LISTING_SORTS.map((s) => {
            const selected = s === active;
            return (
              <li key={s} className="border-b border-border last:border-b-0">
                <Link
                  href={hrefFor(s)}
                  onClick={() => setOpen(false)}
                  aria-current={selected ? "true" : undefined}
                  className={cn(
                    "flex min-h-[52px] items-center justify-between gap-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm",
                    selected ? "font-semibold" : "text-text-2",
                  )}
                >
                  {label(s)}
                  {selected && <Check size={20} aria-hidden className="d-pop" />}
                </Link>
              </li>
            );
          })}
        </ul>
      </BottomSheet>
    </>
  );
}
