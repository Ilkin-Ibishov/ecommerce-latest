import { useMemo, useState } from "react";
import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { getDateRange } from "@/lib/dashboard-date-range";
import { OnboardingChecklist } from "@/components/admin/OnboardingChecklist";
import { useDashboardData } from "./dashboard/useDashboardData";
import { buildQueue } from "./dashboard/queue-items";
import { TodayHeader } from "./dashboard/TodayHeader";
import { TodayQueue } from "./dashboard/TodayQueue";
import { TodayTiles } from "./dashboard/TodayTiles";
import { useTodaySales } from "./dashboard/useTodaySales";

// ─── Today (Bu gün) ───────────────────────────────────────────
// Greeting, then today's three numbers, then what waits for the owner. The period's full numbers
// and lists live on /admin/reports (Pul › Hesabatlar). The queue uses this month's data, as before.
export default function DashboardPage() {
  const { t } = useI18n();
  const [reloadNonce, setReloadNonce] = useState(0);
  const dateRange = useMemo(() => getDateRange("thisMonth"), []);
  const {
    loading, loadError, kpis, recentOrders, lowStockSignals, signals, agedOrderHoldsCount, signalsFailed, signalsLoading,
  } = useDashboardData(t, dateRange, reloadNonce);
  const sales = useTodaySales(reloadNonce);

  const queue = useMemo(
    () => buildQueue(t, kpis, recentOrders, signals, lowStockSignals, agedOrderHoldsCount),
    [t, kpis, recentOrders, signals, lowStockSignals, agedOrderHoldsCount],
  );
  const lowStockCount = signals?.low_stock_count ?? lowStockSignals.length;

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

      <TodayTiles
        today={sales.today}
        yesterday={sales.yesterday}
        loading={sales.loading}
        failed={sales.failed}
        lowStockCount={lowStockCount}
      />

      <TodayQueue items={queue} loading={loading || signalsLoading} signalsFailed={signalsFailed} />

      <Link href="/admin/reports" className="d-link self-start text-sm font-medium text-ink">
        {t("Admin.Dashboard.allReportsLink")}
      </Link>
    </div>
  );
}
