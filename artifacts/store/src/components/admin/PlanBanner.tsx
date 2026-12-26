/**
 * One line above every admin page when the store is paused or its trial ends within 3 days (S15). Shown to
 * the owner only; staff see the pause when a sale is refused. A failed read shows nothing.
 */
import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import type { StorePlanOverview } from "@workspace/api-client-react";
import { useI18n } from "@/lib/i18n/context";
import { Notice } from "@/components/ui/notice";
import { loadPlan } from "@/lib/admin-plan";

import { fill } from "@/lib/i18n/fill";
const TRIAL_WARN_DAYS = 3;

export function PlanBanner() {
  const { t } = useI18n();
  const [location] = useLocation();
  const [s, setS] = useState<StorePlanOverview | null>(null);
  const [loaded, setLoaded] = useState(false);
  // Read when the admin opens and again after the plan page (where the owner may pay or claim), not on every page change.
  const onPlanPage = location.startsWith("/admin/plan");
  useEffect(() => {
    if (onPlanPage) return;
    loadPlan().then(
      (data) => {
        setS(data);
        setLoaded(true);
      },
      () => {
        setS(null);
        setLoaded(true);
      },
    );
  }, [onPlanPage]);
  const pausedFromEdge =
    !loaded && typeof window !== "undefined" && window.__SATIO_STORE__?.paused === true;
  if (onPlanPage || (!s && !pausedFromEdge)) return null;

  // Design D: a borderless tinted strip, the plan link as a small ink button.
  const link = (
    <Link
      href="/admin/plan"
      className="d-press inline-flex h-9 items-center whitespace-nowrap rounded-lg bg-foreground px-3 text-[13px] font-semibold text-background hover:bg-foreground/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 max-md:h-11"
    >
      {t("Admin.Plan.bannerLink")}
    </Link>
  );
  const strip = "d-fade mb-6 items-center rounded-[10px] border-0 px-4 py-2.5 text-[14px] font-medium";
  if (pausedFromEdge || s?.state === "paused") return <Notice tone="danger" className={strip} action={link}>{t("Admin.Plan.banner_paused")}</Notice>;
  if (s?.state === "trial" && (s.trial_days_left ?? 99) <= TRIAL_WARN_DAYS) {
    return <Notice tone="warning" className={strip} action={link}>{fill(t("Admin.Plan.banner_trial"), { days: s.trial_days_left ?? 0 })}</Notice>;
  }
  return null;
}
