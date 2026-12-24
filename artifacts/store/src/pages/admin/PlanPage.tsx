/**
 * Plan and billing (S15, docs/rules/07-plans-and-trial.md): where the store stands, its usage, the three plans,
 * the invoice with the bank details and "I paid". Billing is manual: nothing is charged here.
 */
import { useCallback, useEffect, useState } from "react";
import type { StorePlanOverview } from "@workspace/api-client-react";
import { useI18n } from "@/lib/i18n/context";
import type { TranslationKey } from "@/lib/i18n/messages";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Money } from "@/components/ui/money";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/format-date";
import { choosePlan, loadPlan, markInvoicePaid, refusal, type Interval, type PlanId } from "@/lib/admin-plan";
import { Link } from "wouter";
import { AdminApiError } from "@/lib/admin-fetch";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Panel } from "@/components/ui/panel";
import { PlanUsage } from "./plan/PlanUsage";
import { PlanCard } from "./plan/PlanCard";

import { fill } from "@/lib/i18n/fill";
type T = (k: TranslationKey) => string;
const planName = (t: T, id: string) => t(`Admin.Plan.plan_${id}` as TranslationKey);

function StateNotice({ s, t }: { s: StorePlanOverview; t: T }) {
  const deadline = s.pending_invoice?.claim_deadline;
  switch (s.state) {
    case "trial":
      return <Notice tone="info" title={fill(t("Admin.Plan.stateTrial"), { days: s.trial_days_left ?? 0 })}>{t("Admin.Plan.stateTrialText")}</Notice>;
    case "paid":
      return <Notice tone="success" title={fill(t("Admin.Plan.statePaid"), { plan: planName(t, s.plan ?? ""), date: formatDate(s.paid_until) })} />;
    case "awaiting_confirmation":
      return <Notice tone="warning" title={t("Admin.Plan.stateAwaiting")}>{fill(t("Admin.Plan.stateAwaitingText"), { date: formatDate(deadline) })}</Notice>;
    case "paused":
      return <Notice tone="danger" title={t("Admin.Plan.statePaused")}>{t(`Admin.Plan.pause_${s.pause_reason ?? "trial_ended"}` as TranslationKey)}</Notice>;
    default:
      return <Notice tone="info" title={t("Admin.Plan.stateNone")}>{t("Admin.Plan.stateNoneText")}</Notice>;
  }
}

export default function PlanPage() {
  const { t } = useI18n();
  const [s, setS] = useState<StorePlanOverview | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [interval, setInterval] = useState<Interval>("monthly");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "danger" | "success"; text: string } | null>(null);

  const reload = useCallback(() => {
    setLoadError(false);
    loadPlan().then(setS, () => setLoadError(true));
  }, []);
  useEffect(reload, [reload]);

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
      if (done) setMessage({ tone: "success", text: done });
      reload();
    } catch (err) {
      const { code, body } = refusal(err);
      const known: Record<string, TranslationKey> = {
        claim_pending: "Admin.Plan.claimPending",
        invoice_pending: "Admin.Plan.invoicePending",
        invoice_not_open: "Admin.Plan.invoiceNotOpen",
      };
      const text = code === "over_new_limit"
        ? fill(t("Admin.Plan.overLimit"), { limit: String(body.limit), usage: String(body.usage), resource: t(`Admin.Plan.resource_${String(body.resource)}` as TranslationKey) })
        : code && known[code] ? t(known[code]) : t("Admin.Plan.actionFailed");
      setMessage({ tone: "danger", text });
      // A refusal means the page was out of date (another tab, a double press): show where things stand now.
      if (err instanceof AdminApiError && err.status === 409) reload();
    } finally {
      setBusy(false);
    }
  };

  if (loadError) {
    return <Notice tone="danger" title={t("Admin.Plan.loadFailed")} action={<Button size="sm" variant="outline" onClick={reload}>{t("Admin.Plan.retry")}</Button>} />;
  }
  if (!s) return null;

  const pending = s.pending_invoice;
  const months = s.year_months_charged ?? 10;
  const limit = (n: number | null | undefined) => (n === null || n === undefined ? t("Admin.Plan.unlimited") : String(n));

  return (
    <div className="max-w-5xl space-y-6">
      <AdminPageHeader title={t("Admin.Plan.title")} subtitle={t("Admin.StockUi.plan.subtitle")} />
      <div className="d-rise" style={{ "--i": 1 } as React.CSSProperties}>
        <StateNotice s={s} t={t} />
      </div>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      <PlanUsage
        rows={[
          { label: fill(t("Admin.Plan.usageProducts"), { usage: s.usage.products ?? 0, limit: limit(s.limits ? s.limits.products : null) }), usage: s.usage.products ?? 0, limit: s.limits?.products ?? null },
          { label: fill(t("Admin.Plan.usageStaff"), { usage: s.usage.staff_seats ?? 0, limit: limit(s.limits?.staff) }), usage: s.usage.staff_seats ?? 0, limit: s.limits?.staff ?? null },
        ]}
      />

      {pending && (
        <Panel
          tone="muted"
          title={fill(t("Admin.Plan.invoiceTitle"), { plan: planName(t, pending.plan), interval: t(pending.billing_interval === "yearly" ? "Admin.Plan.perYear" : "Admin.Plan.perMonth") })}
          description={pending.status === "claimed"
            ? fill(t("Admin.Plan.invoiceClaimed"), { date: formatDate(pending.claimed_at) })
            : t("Admin.Plan.invoiceText")}
        >
          <div className="space-y-4">
            <div className="flex items-baseline justify-between gap-3 border-b border-border pb-3 text-sm">
              <span className="text-muted-foreground">{t("Admin.Plan.invoiceAmount")}</span>
              <Money value={pending.amount} className="text-xl font-semibold tabular-nums text-foreground" />
            </div>
            <div className="space-y-1.5 text-sm">
              <p className="font-medium text-foreground">{t("Admin.Plan.bankDetails")}</p>
              {s.bank_details
                ? <pre className="whitespace-pre-wrap rounded-[10px] bg-background p-3 font-mono text-[13px] leading-relaxed text-foreground">{s.bank_details}</pre>
                : <p className="text-muted-foreground">{t("Admin.Plan.bankDetailsMissing")}</p>}
            </div>
            {pending.status === "open" && (
              <Button className="min-h-11 w-full sm:w-auto" disabled={busy} onClick={() => act(() => markInvoicePaid(pending.id), t("Admin.Plan.paidDone"))}>{t("Admin.Plan.paid")}</Button>
            )}
          </div>
        </Panel>
      )}

      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold tracking-[-0.01em] text-foreground">{t("Admin.Plan.choose")}</h2>
            <p className="text-sm text-muted-foreground">{t("Admin.StockUi.plan.sameFeatures")}</p>
          </div>
          <SegmentedControl
            aria-label={t("Admin.Plan.interval")}
            value={interval}
            onValueChange={setInterval}
            options={[
              { value: "monthly", label: t("Admin.Plan.monthly") },
              { value: "yearly", label: fill(t("Admin.Plan.yearly"), { months }) },
            ]}
            className="w-full sm:w-auto sm:min-w-[280px]"
          />
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {s.plans.map((p, i) => {
            const isCurrent = s.plan === p.id;
            return (
              <PlanCard
                key={p.id}
                index={i}
                name={planName(t, p.id)}
                current={isCurrent}
                badge={isCurrent ? <Badge variant="success">{t("Admin.Plan.current")}</Badge> : undefined}
                price={<><Money value={interval === "yearly" ? p.yearly : p.monthly} className="text-[28px] font-semibold tracking-[-0.02em] text-foreground" /> {t(interval === "yearly" ? "Admin.Plan.perYear" : "Admin.Plan.perMonth")}</>}
                limits={[
                  p.limits.products === null ? t("Admin.Plan.productsUnlimited") : fill(t("Admin.Plan.products"), { n: p.limits.products }),
                  fill(t("Admin.Plan.staff"), { n: p.limits.staff }),
                  ...(p.own_domain ? [t("Admin.Plan.ownDomain")] : []),
                ]}
                action={
                  <Button
                    className="min-h-11 w-full"
                    variant={isCurrent ? "outline" : "default"}
                    disabled={busy || pending?.status === "claimed"}
                    onClick={() => act(() => choosePlan(p.id as PlanId, interval))}
                  >
                    {t("Admin.Plan.select")}
                  </Button>
                }
              />
            );
          })}
        </div>
      </section>

      {/* The own domain has its own page (#415); this card only points there. */}
      <section className="flex flex-col gap-2 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h2 className="text-base font-semibold">{t("Admin.Domain.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("Admin.Domain.planLinkText")}</p>
        </div>
        <Link href="/admin/domain" className="inline-flex min-h-11 items-center justify-center rounded-[10px] border border-border px-4 text-sm font-semibold">
          {t("Admin.Domain.planLinkAction")}
        </Link>
      </section>
    </div>
  );
}
