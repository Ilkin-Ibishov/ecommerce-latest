import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import type { DatePreset, DateRange } from "@/lib/dashboard-date-range";
import { KpiCard, computeDelta } from "@/components/admin/dashboard/KpiCard";
import { Skeleton } from "@/components/ui/skeleton";
import type { DashboardKpis } from "@/components/admin/dashboard/dashboard-summary";

const PRESETS: { id: DatePreset; key: string }[] = [
  { id: "7d", key: "Admin.Dashboard.preset7d" },
  { id: "30d", key: "Admin.Dashboard.preset30d" },
  { id: "thisMonth", key: "Admin.Dashboard.presetThisMonth" },
  { id: "90d", key: "Admin.Dashboard.preset90d" },
];

const TILE = "bg-background px-4 first:pl-0 md:px-5";

/** The period's numbers as calm tiles on hairlines, with the period switch above them. */
export function PeriodNumbers({
  loading, kpis, preset, dateRange, onPreset,
}: { loading: boolean; kpis: DashboardKpis; preset: DatePreset; dateRange: DateRange; onPreset: (p: DatePreset) => void }) {
  const { t } = useI18n();
  const showSkeleton = useDelayedFlag(loading);
  const money = (n: number) => `${n.toFixed(2)} AZN`;
  return (
    <section aria-labelledby="today-numbers" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5">
          <h2 id="today-numbers" className="text-xl font-semibold tracking-[-0.02em] text-ink">{t("Admin.Shell.todayNumbers")}</h2>
          <span className="text-[13px] text-muted-foreground">{t(dateRange.labelKey)}</span>
        </div>
        <div role="group" aria-label={t("Admin.Money.periodLabel")} className="flex rounded-[10px] bg-secondary p-1">
          {PRESETS.map(({ id, key }) => (
            <button
              key={id}
              type="button"
              aria-pressed={preset === id}
              onClick={() => onPreset(id)}
              className={cn(
                "d-press min-h-11 rounded-md px-3 text-[13px] font-medium transition-colors md:min-h-8",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                preset === id ? "bg-foreground text-background" : "text-text-2 hover:text-ink",
              )}
            >
              {t(key)}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 gap-px border-y border-border bg-border lg:grid-cols-4" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={cn(TILE, "flex flex-col gap-2.5 py-4")}>
              {showSkeleton && <><Skeleton className="h-3 w-20 rounded-md" /><Skeleton className="h-7 w-28 rounded-md" /><Skeleton className="h-3 w-24 rounded-md" /></>}
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-px border-y border-border bg-border lg:grid-cols-4">
            <KpiCard className={TILE} label={t("Admin.Shell.todayRevenue")} value={money(kpis.revenueCurrent)} accent="" pct={computeDelta(kpis.revenueCurrent, kpis.revenuePrev)} />
            <KpiCard className={cn(TILE, "max-lg:pr-0")} delayMs={80} label={t("Admin.Nav.orders")} value={kpis.ordersCurrent} sub={t("Admin.Shell.todayPendingSub").replace("{count}", String(kpis.pendingCurrent))} accent="" pct={computeDelta(kpis.ordersCurrent, kpis.ordersPrev)} />
            <KpiCard className={cn(TILE, "max-lg:pl-0")} delayMs={160} label={t("Admin.Shell.todayAvgBasket")} value={money(kpis.aovCurrent)} sub={t("Admin.Shell.todayAvgBasketSub").replace("{count}", String(kpis.revenueOrdersCurrent))} accent="" pct={computeDelta(kpis.aovCurrent, kpis.aovPrev)} />
            <KpiCard className={cn(TILE, "max-lg:pr-0")} delayMs={240} label={t("Admin.Shell.todayCustomers")} value={kpis.customersCurrent} accent="" pct={computeDelta(kpis.customersCurrent, kpis.customersPrev)} />
          </div>
          <div className="grid grid-cols-3 gap-px border-b border-border bg-border">
            <KpiCard className={TILE} size="sm" label={t("Admin.Shell.todayPendingTile")} value={kpis.pendingCurrent} accent="" pct={computeDelta(kpis.pendingCurrent, kpis.pendingPrev)} />
            <KpiCard
              className={TILE}
              size="sm"
              label={t("Admin.Shell.todayCancelRate")}
              value={`${kpis.cancelRateCurrent.toFixed(1)}%`}
              sub={t("Admin.Shell.todayCancelledSub").replace("{count}", String(kpis.cancelledCurrent))}
              accent=""
              pct={computeDelta(kpis.cancelRateCurrent, kpis.cancelRatePrev)}
              invertDelta
            />
            <KpiCard className={TILE} size="sm" label={t("Admin.Shell.todayCoupons")} value={kpis.couponUsageCurrent} sub={t("Admin.Dashboard.inSelectedPeriod")} accent="" pct={null} />
          </div>
        </>
      )}
    </section>
  );
}
