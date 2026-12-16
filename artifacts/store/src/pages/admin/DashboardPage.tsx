import { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { getDateRange, type DatePreset, type DateRange } from "@/lib/dashboard-date-range";
import { ORDER_STATUS_KEYS } from "@/lib/order-status-keys";
import { OnboardingChecklist } from "@/components/admin/OnboardingChecklist";
import { useDashboardData } from "./dashboard/useDashboardData";
import { buildQueue } from "./dashboard/queue-items";
import { TodayHeader } from "./dashboard/TodayHeader";
import { TodayQueue } from "./dashboard/TodayQueue";
import { TodayNumbers } from "./dashboard/TodayNumbers";
import { SalesByDay } from "./dashboard/RevenueCharts";
import { BreakdownBars } from "./dashboard/BreakdownBars";
import { LowStockAlert } from "./dashboard/StockSignals";
import { TopProductsTable, RecentOrdersTable } from "./dashboard/DashboardTables";

// ─── Today (design D) ─────────────────────────────────────────
// Greeting, then what waits for the owner, then the period's numbers and lists. Everything comes
// from the data this page already loaded (summary + stock signals); nothing new is fetched.
export default function DashboardPage() {
  const { t } = useI18n();
  const [reloadNonce, setReloadNonce] = useState(0);
  const [preset, setPreset] = useState<DatePreset>("thisMonth");
  const [dateRange, setDateRange] = useState<DateRange>(() => getDateRange("thisMonth"));
  const {
    loading, loadError, kpis, dailyRevenue, statusBreakdown, topProducts,
    recentOrders, lowStockSignals, revenueByCategory, signals, agedOrderHoldsCount, signalsFailed, signalsLoading,
  } = useDashboardData(t, dateRange, reloadNonce);

  const changePreset = (p: DatePreset) => { setPreset(p); setDateRange(getDateRange(p)); };
  const queue = useMemo(
    () => buildQueue(t, kpis, recentOrders, signals, lowStockSignals, agedOrderHoldsCount),
    [t, kpis, recentOrders, signals, lowStockSignals, agedOrderHoldsCount],
  );
  const statusText = (s: string) => (ORDER_STATUS_KEYS[s] ? t(ORDER_STATUS_KEYS[s]) : s);

  return (
    <div className="flex flex-col gap-8 md:gap-10">
      <OnboardingChecklist />
      <TodayHeader waiting={queue.length} loading={loading || signalsLoading} />

      {loadError && (
        <div role="alert" className="d-fade flex flex-wrap items-center justify-between gap-4 rounded-[10px] bg-destructive/[0.06] px-4 py-3.5">
          <div className="flex flex-col gap-0.5">
            <p className="text-sm font-semibold text-destructive">{t("Admin.Common.error")}</p>
            <p className="text-[13px] text-text-2">{loadError}</p>
          </div>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="d-press h-11 rounded-[10px] bg-foreground px-4 text-sm font-medium text-background hover:bg-foreground/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:h-9"
          >
            {t("Admin.Common.retry")}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
        <div className="flex min-w-0 flex-col gap-10">
          <TodayQueue items={queue} loading={loading || signalsLoading} signalsFailed={signalsFailed} />
          {!loading && lowStockSignals.length > 0 && (
            <LowStockAlert signals={signals} lowStockSignals={lowStockSignals} />
          )}
        </div>
        <RecentOrdersTable loading={loading} recentOrders={recentOrders} />
      </div>

      <TodayNumbers loading={loading} kpis={kpis} preset={preset} dateRange={dateRange} onPreset={changePreset} />
      <SalesByDay loading={loading} dailyRevenue={dailyRevenue} />

      <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
        <TopProductsTable loading={loading} dateRange={dateRange} topProducts={topProducts} />
        {!loading && (
          <div className="flex min-w-0 flex-col gap-8">
            <BreakdownBars
              title={t("Admin.Dashboard.ordersByStatus")}
              empty={t("Admin.Dashboard.noOrdersYet")}
              rows={statusBreakdown.map((s) => ({ key: s.name, label: statusText(String(s.name)), value: s.value, display: String(s.value) }))}
            />
            {revenueByCategory.length > 0 && (
              <BreakdownBars
                title={`${t("Admin.Dashboard.revenueByCategory")} · ${t(dateRange.labelKey)}`}
                empty={t("Admin.Dashboard.noSalesData")}
                rows={revenueByCategory.map((c, i) => ({ key: c.category_id ?? `${c.title}-${i}`, label: c.title, value: c.revenue, display: `${c.revenue.toFixed(2)} AZN` }))}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
