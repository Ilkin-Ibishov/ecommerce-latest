/**
 * One line above every admin page when the store is paused or its trial ends within 3 days (S15). Shown to
 * the owner only; staff see the pause when a sale is refused. A failed read shows nothing.
 */
import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import type { StorePlanOverview } from "@workspace/api-client-react";
import { useI18n } from "@/lib/i18n/context";
import { Notice } from "@/components/ui/notice";
import { fill, loadPlan } from "@/lib/admin-plan";

const TRIAL_WARN_DAYS = 3;

export function PlanBanner() {
  const { t } = useI18n();
  const [location] = useLocation();
  const [s, setS] = useState<StorePlanOverview | null>(null);
  // Read when the admin opens and again after the plan page (where the owner may pay or claim), not on every page change.
  const onPlanPage = location.startsWith("/admin/plan");
  useEffect(() => {
    if (onPlanPage) return;
    loadPlan().then(setS, () => setS(null));
  }, [onPlanPage]);
  if (!s || location.startsWith("/admin/plan")) return null;

  const link = <Link href="/admin/plan" className="font-medium underline underline-offset-2 whitespace-nowrap">{t("Admin.Plan.bannerLink")}</Link>;
  if (s.state === "paused") return <Notice tone="danger" className="mb-4" action={link}>{t("Admin.Plan.banner_paused")}</Notice>;
  if (s.state === "trial" && (s.trial_days_left ?? 99) <= TRIAL_WARN_DAYS) {
    return <Notice tone="warning" className="mb-4" action={link}>{fill(t("Admin.Plan.banner_trial"), { days: s.trial_days_left ?? 0 })}</Notice>;
  }
  return null;
}
