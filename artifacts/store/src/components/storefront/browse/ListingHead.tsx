import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n/context";

import { fill } from "@/lib/i18n/fill";
/**
 * Listing page head (Listing board): optional breadcrumb, big title, product count and, on the right,
 * the sort tabs. On phone the count sits under the title and the right slot drops below.
 */
export function ListingHead({ title, count, top, right }: {
  title: string;
  /** null while the first load runs. */
  count: number | null;
  top?: ReactNode;
  right?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <header className="flex flex-col gap-4 md:gap-5">
      {top}
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="d-rise text-[28px] font-semibold leading-[1.1] tracking-[-0.03em] md:text-[36px] lg:text-[44px]">{title}</h1>
          <p aria-live="polite" className="min-h-5 text-sm text-muted-foreground tabular-nums">
            {count === null ? "" : fill(t("StoreBrowse.listing.count"), { count })}
          </p>
        </div>
        {right}
      </div>
    </header>
  );
}
