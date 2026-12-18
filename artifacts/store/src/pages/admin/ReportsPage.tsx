import { useMemo, useState } from "react";
import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { getDateRange, type DatePreset, type DateRange } from "@/lib/dashboard-date-range";
import { ORDER_STATUS_KEYS } from "@/lib/order-status-keys";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { useDashboardData } from "./dashboard/useDashboardData";
import { TodayNumbers } from "./dashboard/TodayNumbers";
import { SalesByDay } from "./dashboard/RevenueCharts";
import { BreakdownBars } from "./dashboard/BreakdownBars";
import { TopProductsTable, RecentOrdersTable } from "./dashboard/DashboardTables";

// Pul › Hesabatlar (route /admin/reports): the period's numbers and lists that used to sit on Bu gün.
export default function ReportsPage() {
  const { t } = useI18n();
  const [reloadNonce, setReloadNonce] = useState(0);
  const [preset, setPreset] = useState<DatePreset>("thisMonth");
  const [dateRange, setDateRange] = useState<DateRange>(() => getDateRange("thisMonth"));
  const {
    loading, loadError, kpis, dailyRevenue, statusBreakdown, topProducts,
    recentOrders, revenueByCategory,
  } = useDashboardData(t, dateRange, reloadNonce);

  const changePreset = (p: DatePreset) => { setPreset(p); setDateRange(getDateRange(p)); };
  const statusText = (s: string) => (ORDER_STATUS_KEYS[s] ? t(ORDER_STATUS_KEYS[s]) : s);

  return (
    <div className="flex flex-col gap-8 md:gap-10">
      <AdminPageHeader title={t("Admin.Nav.tabReports")} />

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

      <TodayNumbers loading={loading} kpis={kpis} preset={preset} dateRange={dateRange} onPreset={changePreset} />
      <Link href="/admin/margins" className="d-link self-start text-sm font-medium text-ink">
        {t("Admin.Nav.margins")}
      </Link>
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

      <RecentOrdersTable loading={loading} recentOrders={recentOrders} />
    </div>
  );
}
