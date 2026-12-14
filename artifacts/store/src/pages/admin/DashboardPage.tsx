import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { getDateRange, type DatePreset, type DateRange } from "@/lib/dashboard-date-range";
import { KpiCard, computeDelta } from "@/components/admin/dashboard/KpiCard";
import { Skeleton } from "@/components/admin/dashboard/DashboardWidgets";
import { useDashboardData } from "./dashboard/useDashboardData";
import { StockSignalsSummary, LowStockAlert } from "./dashboard/StockSignals";
import { RevenueAndStatusCharts, RevenueByCategoryChart } from "./dashboard/RevenueCharts";
import { TopProductsTable, RecentOrdersTable } from "./dashboard/DashboardTables";
import { OnboardingChecklist } from "@/components/admin/OnboardingChecklist";

// ─── Main Page ────────────────────────────────────────────────
export default function DashboardPage() {
  const { t } = useI18n();
  const [reloadNonce, setReloadNonce] = useState(0);
  const [preset, setPreset] = useState<DatePreset>("thisMonth");
  const [dateRange, setDateRange] = useState<DateRange>(() => getDateRange("thisMonth"));
  const {
    loading, loadError, kpis, dailyRevenue, statusBreakdown, topProducts,
    recentOrders, lowStockSignals, revenueByCategory, signals, signalsFailed, signalsLoading,
  } = useDashboardData(t, dateRange, reloadNonce);

  const changePreset = (p: DatePreset) => { setPreset(p); setDateRange(getDateRange(p)); };

  return (
    <div className="space-y-8">
      <OnboardingChecklist />
      {/* ── Header with date range selector ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t("Admin.Dashboard.title")}</h1>
        <div className="flex items-center gap-1.5 flex-wrap">
          {(["7d", "30d", "thisMonth", "90d"] as DatePreset[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => changePreset(p)}
              className={`px-3 py-2.5 min-h-11 sm:min-h-0 sm:py-1.5 rounded-lg text-xs font-medium transition ${
                preset === p ? "bg-primary text-primary-foreground" : "bg-muted/50 text-muted-foreground hover:bg-muted"
              }`}
            >
              {p === "7d" ? t("Admin.Dashboard.preset7d") : p === "30d" ? t("Admin.Dashboard.preset30d") : p === "thisMonth" ? t("Admin.Dashboard.presetThisMonth") : t("Admin.Dashboard.preset90d")}
            </button>
          ))}
          <span className="text-xs text-muted-foreground ml-1 hidden sm:inline">
            {t(dateRange.labelKey)}
          </span>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="bg-destructive/10 border border-destructive/30 text-destructive rounded-xl px-5 py-4 flex items-center justify-between gap-4 flex-wrap"
        >
          <div className="space-y-0.5">
            <p className="text-sm font-semibold">{t("Admin.Common.error")}</p>
            <p className="text-xs opacity-90">{loadError}</p>
          </div>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="px-3 py-1.5 rounded-lg border border-destructive/40 bg-background text-foreground text-xs font-medium hover:bg-muted transition"
          >
            {t("Admin.Common.retry")}
          </button>
        </div>
      )}

      {/* ── Row 1 KPIs ── */}
      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="bg-card border border-border rounded-xl p-5 space-y-3">
              <Skeleton className="h-3 w-24" /><Skeleton className="h-7 w-32" /><Skeleton className="h-3 w-20" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard label={t("Admin.Dashboard.revenue")} value={`${kpis.revenueCurrent.toFixed(2)} AZN`} accent="text-brand" pct={computeDelta(kpis.revenueCurrent, kpis.revenuePrev)} />
          <KpiCard label={t("Admin.Dashboard.orders")} value={kpis.ordersCurrent} sub={`${kpis.pendingCurrent} ${t("Admin.Dashboard.pending")}`} accent="text-blue-400" pct={computeDelta(kpis.ordersCurrent, kpis.ordersPrev)} />
          <KpiCard label={t("Admin.Dashboard.avgOrderValue")} value={`${kpis.aovCurrent.toFixed(2)} AZN`} accent="text-purple-400" pct={computeDelta(kpis.aovCurrent, kpis.aovPrev)} />
          <KpiCard label={t("Admin.Dashboard.pendingOrders")} value={kpis.pendingCurrent} sub={t("Admin.Dashboard.awaitingAction")} accent="text-yellow-400" pct={computeDelta(kpis.pendingCurrent, kpis.pendingPrev)} />
        </div>
      )}

      {/* ── Row 2 KPIs ── */}
      {!loading && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <KpiCard label={t("Admin.Dashboard.newCustomers")} value={kpis.customersCurrent} accent="text-cyan-400" pct={computeDelta(kpis.customersCurrent, kpis.customersPrev)} />
          <KpiCard
            label={t("Admin.Dashboard.cancellationRate")}
            value={`${kpis.cancelRateCurrent.toFixed(1)}%`}
            sub={`${kpis.cancelledCurrent} ${t("Admin.Dashboard.cancelled")}`}
            accent={kpis.cancelRateCurrent > 10 ? "text-red-400" : "text-green-400"}
            pct={computeDelta(kpis.cancelRateCurrent, kpis.cancelRatePrev)}
            invertDelta
          />
          <KpiCard label={t("Admin.Dashboard.couponsUsed")} value={kpis.couponUsageCurrent} sub={t("Admin.Dashboard.inSelectedPeriod")} accent="text-pink-400" pct={null} />
        </div>
      )}

      {/* ── Stock Signals Summary ── */}
      <StockSignalsSummary loading={loading || signalsLoading} failed={signalsFailed} signals={signals} lowStockSignals={lowStockSignals} />

      {/* ── Low Stock Alert (SHL-010: single source of truth via /signals/low-stock) ── */}
      {!loading && lowStockSignals.length > 0 && (
        <LowStockAlert signals={signals} lowStockSignals={lowStockSignals} />
      )}

      {/* ── Revenue Chart + Donut ── */}
      <RevenueAndStatusCharts
        loading={loading}
        dateRange={dateRange}
        dailyRevenue={dailyRevenue}
        statusBreakdown={statusBreakdown}
      />

      {/* ── Revenue by Category ── */}
      {!loading && revenueByCategory.length > 0 && (
        <RevenueByCategoryChart dateRange={dateRange} revenueByCategory={revenueByCategory} />
      )}

      {/* ── Top Products ── */}
      <TopProductsTable loading={loading} dateRange={dateRange} topProducts={topProducts} />

      {/* ── Recent Orders ── */}
      <RecentOrdersTable loading={loading} recentOrders={recentOrders} />
    </div>
  );
}
