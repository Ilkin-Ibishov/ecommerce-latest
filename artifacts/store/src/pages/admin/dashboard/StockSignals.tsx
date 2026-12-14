import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import type { SignalsSummary } from "@/components/admin/dashboard/dashboard-summary";
import type { LowStockSignalVariant } from "./types";

import { dButtonVariants } from "@/components/ui/button";
/**
 * Products running low or sold out (from /signals/low-stock, SHL-010), as hairline rows with the
 * amount left on the right. Sold out reads in red, low in amber; "Manage" opens the stock list.
 */
export function LowStockAlert({ signals, lowStockSignals }: { signals: SignalsSummary | null; lowStockSignals: LowStockSignalVariant[] }) {
  const { t } = useI18n();
  const count = signals?.low_stock_count ?? lowStockSignals.length;
  return (
    <section aria-labelledby="today-low-stock" className="flex min-w-0 flex-col">
      <div className="flex items-baseline justify-between gap-3 pb-2.5">
        <h2 id="today-low-stock" className="text-sm font-semibold text-ink">
          {t("Admin.Shell.todayStockTitle")}
          <span className="ml-2 font-normal text-muted-foreground">
            {t("Admin.Dashboard.lowStockMessage").replace("{count}", String(count))}
          </span>
        </h2>
        <Link href="/admin/inventory?filter=low_stock" className="d-link shrink-0 text-[13px] font-medium text-ink">
          {t("Admin.Dashboard.manage")}
        </Link>
      </div>
      <ul className="border-t border-border">
        {lowStockSignals.slice(0, 10).map((item) => {
          const out = item.status === "out" || item.available_quantity <= 0;
          return (
            <li key={item.variant_id} className="flex min-h-12 items-center gap-3 border-b border-border px-1 py-2 transition-colors duration-(--d-touch) hover:bg-muted">
              <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", out ? "bg-destructive" : "bg-warning")} />
              <span className="min-w-0 flex-1 truncate text-sm text-ink">
                {item.product_title ?? item.product_id}
                {item.variant_sku ? <span className="text-muted-foreground"> · {item.variant_sku}</span> : null}
              </span>
              <span className={cn("shrink-0 text-[13px] font-semibold tabular-nums", out ? "text-destructive" : "text-warning")}>
                {out ? t("Admin.Dashboard.outOfStock") : t("Admin.Dashboard.stockLeft").replace("{count}", String(item.available_quantity))}
              </span>
              <Link
                href={`/admin/products/${item.product_id}/edit`}
                className={dButtonVariants({ variant: "outline", size: "sm", className: "shrink-0 bg-transparent hover:bg-background max-md:min-h-11" })}
              >
                {t("Admin.Common.edit")}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
