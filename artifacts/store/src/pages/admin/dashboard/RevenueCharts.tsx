import type { CSSProperties } from "react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { Skeleton } from "@/components/admin/dashboard/DashboardWidgets";
import type { DailyRevenue } from "@/components/admin/dashboard/dashboard-summary";

/**
 * Sales by day as plain bars (design D): ink bars, today's bar in the shop's accent, growing in
 * from the baseline one after another. A hover title gives each day's amount; the heading line
 * names the best day for screen readers and quick reading.
 */
export function SalesByDay({ loading, dailyRevenue }: { loading: boolean; dailyRevenue: DailyRevenue[] }) {
  const { t } = useI18n();
  const showSkeleton = useDelayedFlag(loading);
  const max = Math.max(0, ...dailyRevenue.map((d) => d.revenue));
  const best = dailyRevenue.reduce<DailyRevenue | null>((b, d) => (d.revenue > (b?.revenue ?? 0) ? d : b), null);
  const last = dailyRevenue.length - 1;
  const labelIdx = new Set([0, Math.floor(last / 2), last]);
  return (
    <section aria-labelledby="today-sales-days" className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="today-sales-days" className="text-sm font-semibold text-ink">{t("Admin.Shell.todaySalesByDay")}</h2>
        {best && (
          <span className="text-[13px] text-muted-foreground tabular-nums">
            {t("Admin.Shell.todayBest")}: <span className="font-medium text-ink">{best.date} · {best.revenue.toFixed(2)} AZN</span>
          </span>
        )}
      </div>
      {loading ? (
        <div className="h-[120px]">{showSkeleton && <Skeleton className="h-full w-full rounded-[10px]" />}</div>
      ) : max <= 0 ? (
        <p className="flex h-[120px] items-center justify-center rounded-[10px] bg-muted text-sm text-muted-foreground">
          {t("Admin.Shell.todayNoSales")}
        </p>
      ) : (
        <>
          <div aria-hidden="true" className={cn("flex h-[120px] items-end", dailyRevenue.length > 40 ? "gap-px" : "gap-1 md:gap-1.5")}>
            {dailyRevenue.map((d, i) => (
              <span
                key={`${d.date}-${i}`}
                title={`${d.date} · ${d.revenue.toFixed(2)} AZN`}
                style={{ height: `${Math.max(2, (d.revenue / max) * 100)}%`, "--i": Math.min(i, 30) } as CSSProperties}
                className={cn(
                  "admin-bar-grow min-w-0 flex-1 rounded-t-[3px] transition-opacity duration-(--d-touch) hover:opacity-70",
                  i === last ? "bg-primary" : "bg-foreground",
                )}
              />
            ))}
          </div>
          <div aria-hidden="true" className="flex justify-between text-xs text-subtle tabular-nums">
            {dailyRevenue.map((d, i) => (labelIdx.has(i) ? <span key={i} className={cn(i === last && "text-ink")}>{d.date}</span> : null))}
          </div>
        </>
      )}
    </section>
  );
}
