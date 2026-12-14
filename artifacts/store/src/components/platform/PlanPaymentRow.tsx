/**
 * One plan invoice on the platform Plan payments page. Confirm and reject ask once more in the row
 * before anything is sent, because both change the shop's plan at once.
 */
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { canReject, type PendingPlanInvoice } from "@/lib/platform/plan-payments";

export type RowAction = "confirm" | "reject";

export const BTN =
  "px-3 py-1 text-xs rounded-md disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";
const PRIMARY = "bg-primary text-primary-foreground hover:bg-primary/90";
const QUIET = "border border-border hover:bg-muted";

export function formatWhen(iso: string | null, locale?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
}

export const money = (inv: PendingPlanInvoice): string => `${Number(inv.amount).toFixed(2)} ${inv.currency}`;

interface Props {
  inv: PendingPlanInvoice;
  asking: RowAction | null;
  busy: boolean;
  locked: boolean;
  onAsk: (action: RowAction | null) => void;
  onRun: (action: RowAction) => void;
}

export function PlanPaymentRow({ inv, asking, busy, locked, onAsk, onRun }: Props) {
  const { t, locale } = useI18n();
  const planName: Record<string, string> = {
    start: t("Platform.planPayments.planStart"),
    business: t("Platform.planPayments.planBusiness"),
    pro: t("Platform.planPayments.planPro"),
  };
  const claimed = inv.status === "claimed";

  return (
    <tr className="border-t border-border align-top" data-testid={`plan-invoice-${inv.id}`}>
      <td className="px-4 py-2">
        <div className="font-medium">{inv.store_name ?? inv.stores?.slug ?? "—"}</div>
        {inv.stores?.slug && inv.store_name && <div className="text-xs text-muted-foreground">{inv.stores.slug}</div>}
      </td>
      <td className="px-4 py-2">
        {planName[inv.plan] ?? inv.plan}
        <span className="text-muted-foreground">
          {" · "}
          {inv.billing_interval === "yearly" ? t("Platform.planPayments.yearly") : t("Platform.planPayments.monthly")}
        </span>
      </td>
      <td className="px-4 py-2 text-right font-medium tabular-nums">{money(inv)}</td>
      <td className="px-4 py-2">
        <span
          className={cn(
            "px-2 py-0.5 rounded-full text-xs font-medium",
            claimed ? "bg-yellow-100 text-yellow-800" : "bg-muted text-muted-foreground",
          )}
        >
          {claimed ? t("Platform.planPayments.claimed") : t("Platform.planPayments.open")}
        </span>
      </td>
      <td className="px-4 py-2 text-muted-foreground">{formatWhen(claimed ? inv.claimed_at : inv.created_at, locale)}</td>
      <td className="px-4 py-2">
        {asking ? (
          <div className="flex flex-col gap-2">
            <span>
              {asking === "confirm"
                ? t("Platform.planPayments.askConfirm").replace("{amount}", money(inv))
                : t("Platform.planPayments.askReject")}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => onRun(asking)}
                className={cn(
                  BTN,
                  asking === "confirm" ? PRIMARY : "bg-destructive text-destructive-foreground hover:bg-destructive/90",
                )}
              >
                {busy
                  ? t("Platform.planPayments.working")
                  : asking === "confirm"
                    ? t("Platform.planPayments.yesConfirm")
                    : t("Platform.planPayments.yesReject")}
              </button>
              <button type="button" disabled={busy} onClick={() => onAsk(null)} className={cn(BTN, QUIET)}>
                {t("Platform.planPayments.cancel")}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex gap-2">
            <button type="button" disabled={locked} onClick={() => onAsk("confirm")} className={cn(BTN, PRIMARY)}>
              {t("Platform.planPayments.confirm")}
            </button>
            {canReject(inv) && (
              <button
                type="button"
                disabled={locked}
                onClick={() => onAsk("reject")}
                className={cn(BTN, "border border-destructive text-destructive hover:bg-destructive/10")}
              >
                {t("Platform.planPayments.reject")}
              </button>
            )}
          </div>
        )}
      </td>
    </tr>
  );
}
