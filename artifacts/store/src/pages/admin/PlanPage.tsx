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
import { choosePlan, fill, loadPlan, markInvoicePaid, refusal, type Interval, type PlanId } from "@/lib/admin-plan";
import { OwnDomainSection } from "@/components/admin/OwnDomainSection";
import { AdminApiError } from "@/lib/admin-fetch";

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
    <div className="space-y-6 max-w-4xl">
      <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.03em] text-foreground sm:text-[32px]">{t("Admin.Plan.title")}</h1>
      <StateNotice s={s} t={t} />
      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      <section className="space-y-1 text-sm">
        <h2 className="text-base font-semibold">{t("Admin.Plan.usageTitle")}</h2>
        <p>{fill(t("Admin.Plan.usageProducts"), { usage: s.usage.products ?? 0, limit: limit(s.limits ? s.limits.products : null) })}</p>
        <p>{fill(t("Admin.Plan.usageStaff"), { usage: s.usage.staff_seats ?? 0, limit: limit(s.limits?.staff) })}</p>
      </section>

      {pending && (
        <section className="space-y-3 rounded-lg border p-4">
          <h2 className="text-base font-semibold">
            {fill(t("Admin.Plan.invoiceTitle"), { plan: planName(t, pending.plan), interval: t(pending.billing_interval === "yearly" ? "Admin.Plan.perYear" : "Admin.Plan.perMonth") })}
          </h2>
          <p className="text-sm">
            {pending.status === "claimed"
              ? fill(t("Admin.Plan.invoiceClaimed"), { date: formatDate(pending.claimed_at) })
              : t("Admin.Plan.invoiceText")}
          </p>
          <p className="text-sm">{t("Admin.Plan.invoiceAmount")}: <Money value={pending.amount} className="font-semibold" /></p>
          <div className="text-sm">
            <p className="font-medium">{t("Admin.Plan.bankDetails")}</p>
            {s.bank_details ? <pre className="whitespace-pre-wrap font-sans">{s.bank_details}</pre> : <p className="text-muted-foreground">{t("Admin.Plan.bankDetailsMissing")}</p>}
          </div>
          {pending.status === "open" && (
            <Button disabled={busy} onClick={() => act(() => markInvoicePaid(pending.id), t("Admin.Plan.paidDone"))}>{t("Admin.Plan.paid")}</Button>
          )}
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-base font-semibold">{t("Admin.Plan.choose")}</h2>
        <SegmentedControl
          aria-label={t("Admin.Plan.interval")}
          value={interval}
          onValueChange={setInterval}
          options={[
            { value: "monthly", label: t("Admin.Plan.monthly") },
            { value: "yearly", label: fill(t("Admin.Plan.yearly"), { months }) },
          ]}
          className="max-w-md"
        />
        <div className="grid gap-4 sm:grid-cols-3">
          {s.plans.map((p) => {
            const isCurrent = s.plan === p.id;
            return (
              <div key={p.id} className="flex flex-col gap-2 rounded-lg border p-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold">{planName(t, p.id)}</h3>
                  {isCurrent && <Badge variant="success">{t("Admin.Plan.current")}</Badge>}
                </div>
                <p><Money value={interval === "yearly" ? p.yearly : p.monthly} className="text-lg font-bold" /> {t(interval === "yearly" ? "Admin.Plan.perYear" : "Admin.Plan.perMonth")}</p>
                <ul className="text-sm text-muted-foreground space-y-0.5">
                  <li>{p.limits.products === null ? t("Admin.Plan.productsUnlimited") : fill(t("Admin.Plan.products"), { n: p.limits.products })}</li>
                  <li>{fill(t("Admin.Plan.staff"), { n: p.limits.staff })}</li>
                  {p.own_domain && <li>{t("Admin.Plan.ownDomain")}</li>}
                </ul>
                <Button
                  className="mt-auto"
                  variant={isCurrent ? "outline" : "default"}
                  disabled={busy || pending?.status === "claimed"}
                  onClick={() => act(() => choosePlan(p.id as PlanId, interval))}
                >
                  {t("Admin.Plan.select")}
                </Button>
              </div>
            );
          })}
        </div>
      </section>

      {/* A store from before plans keeps a domain it has, but adding one needs paid Pro (the API refuses it). */}
      <OwnDomainSection allowed={!!s.own_domain?.allowed && s.state !== "none"} until={s.own_domain?.until ?? null} />
    </div>
  );
}
