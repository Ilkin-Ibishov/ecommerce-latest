/**
 * The plan payment that waits for the selected store, in the side panel of the platform console
 * (board 44). Confirm and "Not found" (reject) ask once more before anything is sent, as on the Plan
 * payments page, because both change the shop's plan at once (decisions 2026-12-14).
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatAzn } from "@/lib/format-money";
import { useI18n } from "@/lib/i18n/context";
import { canReject, decide, type ActionError, type PendingPlanInvoice } from "@/lib/platform/plan-payments";

type Asking = "confirm" | "reject" | null;

export interface PaymentOutcome {
  tone: "success" | "danger";
  text: string;
}

function day(iso: string | null, locale?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString(locale, { dateStyle: "medium" });
}

export function StorePaymentCard({
  inv,
  storeName,
  onDone,
}: {
  inv: PendingPlanInvoice;
  storeName: string;
  onDone: (outcome: PaymentOutcome) => void;
}) {
  const { t, locale } = useI18n();
  const [asking, setAsking] = useState<Asking>(null);
  const [busy, setBusy] = useState(false);

  const planName: Record<string, string> = {
    start: t("Platform.planPayments.planStart"),
    business: t("Platform.planPayments.planBusiness"),
    pro: t("Platform.planPayments.planPro"),
  };
  const amount = formatAzn(inv.amount);
  const interval =
    inv.billing_interval === "yearly" ? t("Platform.planPayments.yearly") : t("Platform.planPayments.monthly");
  const claimed = inv.status === "claimed";
  const body = t(claimed ? "PlatformConsole.payment.claimed" : "PlatformConsole.payment.open")
    .replace("{plan}", planName[inv.plan] ?? inv.plan)
    .replace("{interval}", interval)
    .replace("{amount}", amount);

  const errorText: Record<ActionError, string> = {
    already_decided: t("Platform.planPayments.errorAlreadyDecided"),
    not_found: t("Platform.planPayments.errorNotFound"),
    forbidden: t("Platform.planPayments.errorForbidden"),
    failed: t("Platform.planPayments.errorFailed"),
  };

  const run = async (action: "confirm" | "reject") => {
    setBusy(true);
    const result = await decide(inv.id, action);
    setBusy(false);
    setAsking(null);
    if (!result.ok) {
      onDone({ tone: "danger", text: errorText[result.error] });
      return;
    }
    const text =
      action === "confirm"
        ? t("Platform.planPayments.confirmedNotice")
            .replace("{store}", storeName)
            .replace("{from}", day(result.invoice.period_start, locale))
            .replace("{to}", day(result.invoice.period_end, locale))
        : t("Platform.planPayments.rejectedNotice").replace("{store}", storeName);
    onDone({ tone: "success", text });
  };

  return (
    <div className="platform-pay-card flex flex-col gap-2.5 rounded-[10px] bg-background p-3.5" data-testid="store-payment-card">
      <strong className="text-[15px] font-semibold">{t("PlatformConsole.payment.title")}</strong>
      <p className="text-[13px] text-muted-foreground">{body}</p>
      {asking ? (
        <>
          <p className="text-[13px]">
            {asking === "confirm"
              ? t("Platform.planPayments.askConfirm").replace("{amount}", amount)
              : t("Platform.planPayments.askReject")}
          </p>
          <div className="flex gap-2">
            <Button
              className="flex-1"
              variant={asking === "confirm" ? "default" : "destructive"}
              disabled={busy}
              onClick={() => void run(asking)}
            >
              {busy
                ? t("Platform.planPayments.working")
                : asking === "confirm"
                  ? t("Platform.planPayments.yesConfirm")
                  : t("Platform.planPayments.yesReject")}
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => setAsking(null)}>
              {t("Platform.planPayments.cancel")}
            </Button>
          </div>
        </>
      ) : (
        <div className="flex gap-2">
          <Button className="flex-1" onClick={() => setAsking("confirm")}>
            {t("PlatformConsole.payment.confirm")}
          </Button>
          {canReject(inv) && (
            <Button variant="outline" onClick={() => setAsking("reject")}>
              {t("PlatformConsole.payment.notFound")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
