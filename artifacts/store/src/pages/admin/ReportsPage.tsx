import { useMemo, useState } from "react";
import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { Notice } from "@/components/ui/notice";
import { dButtonVariants } from "@/components/ui/button";
import { getDateRange, type DatePreset, type DateRange } from "@/lib/dashboard-date-range";
import { ORDER_STATUS_KEYS } from "@/lib/order-status-keys";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { useDashboardData } from "./dashboard/useDashboardData";
import { PeriodNumbers } from "./dashboard/PeriodNumbers";
import { SalesByDay } from "./dashboard/RevenueCharts";
import { BreakdownBars } from "./dashboard/BreakdownBars";
import { TopProductsTable, RecentOrdersTable } from "./dashboard/DashboardTables";

// Sifarişlər › Hesabat (route /admin/reports; Pul audit 2026-12-24: these are order numbers): the period's numbers and lists that used to sit on Bu gün.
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
        <Notice
          tone="danger"
          title={t("Admin.Common.error")}
          action={<button type="button" onClick={() => setReloadNonce((n) => n + 1)} className={dButtonVariants({ variant: "outline" })}>{t("Admin.Common.retry")}</button>}
        >
          {loadError}
        </Notice>
      )}

      <PeriodNumbers loading={loading} kpis={kpis} preset={preset} dateRange={dateRange} onPreset={changePreset} />
      <p className="text-sm text-muted-foreground">
        {t("Admin.Money.reportsOrdersOnly")}{" "}
        <Link href="/admin/money" className="d-link font-medium text-ink">{t("Admin.Money.reportsOrdersOnlyLink")}</Link>
      </p>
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
