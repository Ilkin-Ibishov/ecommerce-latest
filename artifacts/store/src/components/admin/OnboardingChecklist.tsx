/**
 * Getting started checklist on the dashboard (S15, bible §7). Hidden once every step that exists is done.
 * Delivery methods come with a later slice, so that step shows as coming soon.
 */
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { CheckCircle2, Circle, Clock } from "lucide-react";
import type { OnboardingChecklist as Checklist } from "@workspace/api-client-react";
import { useI18n } from "@/lib/i18n/context";
import type { TranslationKey } from "@/lib/i18n/messages";
import { loadOnboarding } from "@/lib/admin-plan";

const LINKS: Record<string, string> = {
  first_product: "/admin/products/new",
  whatsapp_sender: "/admin/settings",
  store_live: "/admin/plan",
};

export function OnboardingChecklist() {
  const { t } = useI18n();
  const [list, setList] = useState<Checklist | null>(null);
  useEffect(() => {
    loadOnboarding().then(setList, () => setList(null));
  }, []);
  if (!list || list.done) return null;

  return (
    <section className="d-rise flex flex-col gap-3 rounded-2xl bg-muted p-5" aria-labelledby="onboarding-title">
      <h2 id="onboarding-title" className="text-base font-semibold text-ink">{t("Admin.Onboarding.title")}</h2>
      <ul className="flex flex-col gap-2 text-sm">
        {list.steps.map((s) => {
          const label = t(`Admin.Onboarding.step_${s.id}` as TranslationKey);
          // A paused plan is the owner's to renew; a store that is not open for any other reason only the platform can open.
          const platformOnly = s.id === "store_live" && s.reason === "platform";
          const href = s.status === "todo" && !platformOnly ? LINKS[s.id] : undefined;
          const Icon = s.status === "done" ? CheckCircle2 : s.status === "todo" ? Circle : Clock;
          const state = s.status === "done" ? t("Admin.Onboarding.done") : s.status === "todo" ? t("Admin.Onboarding.todo") : t("Admin.Onboarding.notAvailable");
          return (
            <li key={s.id} className="flex min-h-8 items-center gap-2.5">
              <Icon size={18} aria-hidden="true" className={s.status === "done" ? "text-success" : "text-subtle"} />
              {href ? <Link href={href} className="font-medium text-ink underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground">{label}</Link> : <span className={s.status === "not_available" ? "text-muted-foreground" : s.status === "done" ? "text-text-2 line-through decoration-subtle" : "text-ink"}>{label}</span>}
              <span className="sr-only">: {state}</span>
              {s.status === "not_available" && <span className="text-xs text-muted-foreground">({state})</span>}
              {platformOnly && <span className="text-xs text-muted-foreground">({t("Admin.Onboarding.platformOpens")})</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
