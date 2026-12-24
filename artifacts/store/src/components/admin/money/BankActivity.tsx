import { Money } from "@/components/ui/money";
import { MobileRows } from "@/components/admin/MobileRows";
import { useI18n } from "@/lib/i18n/context";
import { formatDate, formatDateTime } from "@/lib/format-date";
import { CHECK_REASONS, type MoneyActivity } from "./money-api";
import { ReverseButton } from "./ReverseButton";

// The bank's latest records (S8 AC 6, 9, 10): payouts and movements can be undone with a reason; checks stay as kept.
// Pul audit 2026-12-24: each record is two short lines (what and how much, then date and details), not one sentence.
export function BankActivity({ activity, onChanged }: { activity: MoneyActivity; onChanged: () => void }) {
  const { t } = useI18n();
  const { payouts, movements, checks } = activity;
  const reversed = <span className="text-[13px] text-muted-foreground">{t("Admin.Money.reversed")}</span>;
  return (
    <div className="space-y-4 text-sm">
      <section aria-labelledby="payouts-title" className="space-y-1">
        <h3 id="payouts-title" className="font-semibold text-ink">{t("Admin.Money.payoutsTitle")}</h3>
        {payouts.length === 0 ? <p className="text-muted-foreground">{t("Admin.Money.none")}</p> : (
          <MobileRows rows={payouts} getRowKey={(p) => p.id} render={(p) => ({
            title: p.days.map(formatDate).join(", "), amount: <Money value={p.received_amount} />, struck: p.reversed,
            meta: [<>{t("Admin.Money.commission")} <Money value={p.commission} /></>],
            footer: p.reversed ? reversed : <ReverseButton path={`/admin/bank/payouts/${p.id}/reverse`} label={t("Admin.Money.undo")} onDone={onChanged} />,
          })} />
        )}
      </section>
      <section aria-labelledby="moves-title" className="space-y-1">
        <h3 id="moves-title" className="font-semibold text-ink">{t("Admin.Money.movesTitle")}</h3>
        {movements.length === 0 ? <p className="text-muted-foreground">{t("Admin.Money.none")}</p> : (
          <MobileRows rows={movements} getRowKey={(m) => m.id} render={(m) => ({
            title: t(m.kind === "transfer_in" ? "Admin.Money.transferIn" : "Admin.Money.transferOut"),
            amount: <Money value={m.amount} />, struck: m.reversed, meta: [formatDateTime(m.created_at), m.reason],
            footer: m.reversed ? reversed : <ReverseButton path={`/admin/bank/movements/${m.id}/reverse`} label={t("Admin.Money.reverse")} onDone={onChanged} />,
          })} />
        )}
      </section>
      <section aria-labelledby="checks-title" className="space-y-1">
        <h3 id="checks-title" className="font-semibold text-ink">{t("Admin.Money.checksTitle")}</h3>
        <MobileRows rows={checks} getRowKey={(c) => c.id} render={(c) => ({
          title: t(c.kind === "start" ? "Admin.Money.checkStart" : "Admin.Money.checkCheck"),
          amount: <Money value={c.actual_balance} />,
          aside: Number(c.difference) !== 0 ? <Money value={c.difference} signed tone="auto" className="text-[13px]" /> : undefined,
          meta: [formatDateTime(c.created_at), Number(c.difference) !== 0 && c.reason ? t(CHECK_REASONS[c.reason]) : null, c.note],
        })} />
      </section>
    </div>
  );
}
