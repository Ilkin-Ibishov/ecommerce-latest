import { useMemo, useState } from "react";
import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { Notice } from "@/components/ui/notice";
import { dButtonVariants } from "@/components/ui/button";
import { getDateRange } from "@/lib/dashboard-date-range";
import { OnboardingChecklist } from "@/components/admin/OnboardingChecklist";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useDashboardData } from "./dashboard/useDashboardData";
import { buildQueue, lowStockOnlyCount } from "./dashboard/queue-items";
import { TodayHeader } from "./dashboard/TodayHeader";
import { TodayQueue } from "./dashboard/TodayQueue";
import { TodayTiles } from "./dashboard/TodayTiles";
import { useTodaySales } from "./dashboard/useTodaySales";
import { AttentionList } from "@/components/admin/money/AttentionList";
import { useMoneyPlaces } from "@/components/admin/money/money-places";

// ─── Today (Bu gün) ───────────────────────────────────────────
// Greeting, then today's three numbers, then what waits for the owner. The period's full numbers
// and lists live on /admin/reports (Pul › Hesabatlar). The queue uses this month's data, as before.
export default function DashboardPage() {
  const { t, locale } = useI18n();
  // #541: Today needs money.view; the onboarding checklist is the owner's (GET /admin/onboarding: OWNER).
  const { isOwner, can } = useAdminRole();
  const [reloadNonce, setReloadNonce] = useState(0);
  const dateRange = useMemo(() => getDateRange("thisMonth"), []);
  const {
    loading, loadError, kpis, recentOrders, lowStockSignals, signals, agedOrderHoldsCount, signalsFailed, lowStockFailed, signalsLoading,
  } = useDashboardData(t, dateRange, reloadNonce, "today");
  const sales = useTodaySales(reloadNonce);
  // Pul v2: the same "Sizdən gözləyir" cards as the money page (an open till, cash a courier holds, a debt over its limit).
  const places = useMoneyPlaces(reloadNonce, can("money.view"));

  const queue = useMemo(
    () => buildQueue(t, kpis, recentOrders, signals, lowStockSignals, agedOrderHoldsCount, locale),
    [t, kpis, recentOrders, signals, lowStockSignals, agedOrderHoldsCount, locale],
  );
  const lowStock = signalsLoading || lowStockFailed ? null : lowStockOnlyCount(lowStockSignals);

  return (
    <div className="flex flex-col gap-8 md:gap-10">
      <TodayHeader waiting={queue.length} loading={loading || signalsLoading} />

      {loadError && (
        <Notice
          tone="danger"
          title={t("Admin.Common.error")}
          action={<button type="button" onClick={() => setReloadNonce((n) => n + 1)} className={dButtonVariants({ variant: "outline" })}>{t("Admin.Common.retry")}</button>}
        >
          {loadError}
        </Notice>
      )}

      <TodayTiles
        today={sales.today}
        yesterday={sales.yesterday}
        loading={sales.loading}
        failed={sales.failed}
        lowStockCount={lowStock}
      />

      <TodayQueue items={queue} loading={loading || signalsLoading} signalsFailed={signalsFailed} />

      {can("money.view") && <AttentionList places={places} />}

      {isOwner && <OnboardingChecklist />}

      <Link href="/admin/reports" className="d-link self-start text-sm font-medium text-ink">
        {t("Admin.Dashboard.allReportsLink")}
      </Link>
    </div>
  );
}
