import { useMemo, useState } from "react";
import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { Notice } from "@/components/ui/notice";
import { dButtonVariants } from "@/components/ui/button";
import { OnboardingChecklist } from "@/components/admin/OnboardingChecklist";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useTodayData } from "./dashboard/useTodayData";
import { buildQueue } from "./dashboard/queue-items";
import { TodayHeader } from "./dashboard/TodayHeader";
import { TodayQueue } from "./dashboard/TodayQueue";
import { TodayTiles } from "./dashboard/TodayTiles";
import { AttentionList } from "@/components/admin/money/AttentionList";

// ─── Today (Bu gün) ───────────────────────────────────────────
// Greeting, then what waits for the owner, then today's numbers (owner, 31 Dec: the jobs come first, so on a
// phone they show above the bottom bar). The period's full numbers and lists live on /admin/reports
// (Pul › Hesabatlar). The queue uses this month's data, as before.
// Everything comes from one GET /admin/today (useTodayData); the server leaves out what the role may not read.
export default function DashboardPage() {
  const { t, locale } = useI18n();
  // #541: Today needs money.view; the onboarding checklist is the owner's (GET /admin/onboarding: OWNER).
  const { isOwner, can } = useAdminRole();
  const [reloadNonce, setReloadNonce] = useState(0);
  const {
    loading, loadError, kpis, recentOrders, signals, lowStockSignals, lowStockCount, agedOrderHoldsCount, signalsFailed,
    sales, places, onboarding,
  } = useTodayData(t, reloadNonce);

  const queue = useMemo(
    () => buildQueue(t, kpis, recentOrders, signals, lowStockSignals, agedOrderHoldsCount, locale),
    [t, kpis, recentOrders, signals, lowStockSignals, agedOrderHoldsCount, locale],
  );

  return (
    <div className="flex flex-col gap-6 md:gap-10">
      <TodayHeader waiting={queue.length} loading={loading} />

      {loadError && (
        <Notice
          tone="danger"
          title={t("Admin.Common.error")}
          action={<button type="button" onClick={() => setReloadNonce((n) => n + 1)} className={dButtonVariants({ variant: "outline" })}>{t("Admin.Common.retry")}</button>}
        >
          {loadError}
        </Notice>
      )}

      <TodayQueue items={queue} loading={loading} signalsFailed={signalsFailed} />

      <TodayTiles
        today={sales.today}
        yesterday={sales.yesterday}
        loading={sales.loading}
        failed={sales.failed}
        lowStockCount={lowStockCount}
      />

      {can("money.view") && <AttentionList places={places} title={t("Admin.Shell.todayMoneyTitle")} />}

      {isOwner && <OnboardingChecklist list={onboarding} />}

      <Link href="/admin/reports" className="d-link self-start text-sm font-medium text-ink">
        {t("Admin.Dashboard.allReportsLink")}
      </Link>
    </div>
  );
}
