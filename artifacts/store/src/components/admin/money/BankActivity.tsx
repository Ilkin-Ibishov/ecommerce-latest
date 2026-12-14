import { Money } from "@/components/ui/money";
import { useI18n } from "@/lib/i18n/context";
import { formatDate, formatDateTime } from "@/lib/format-date";
import { CHECK_REASONS, type MoneyActivity } from "./money-api";
import { ReverseButton } from "./ReverseButton";

// The bank's latest records (S8 AC 6, 9, 10): payouts and movements can be undone with a reason; checks stay as kept.
export function BankActivity({ activity, onChanged }: { activity: MoneyActivity; onChanged: () => void }) {
  const { t } = useI18n();
  const { payouts, movements, checks } = activity;
  return (
    <div className="space-y-4 text-sm">
      <section aria-labelledby="payouts-title" className="space-y-1">
        <h3 id="payouts-title" className="font-semibold text-ink">{t("Admin.Money.payoutsTitle")}</h3>
        {payouts.length === 0 ? <p className="text-muted-foreground">{t("Admin.Money.none")}</p> : (
          <ul className="divide-y divide-border">
            {payouts.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-1">
                <span className={p.reversed ? "line-through" : undefined}>
                  {p.days.map(formatDate).join(", ")}: <Money value={p.received_amount} /> ({t("Admin.Money.commission")} <Money value={p.commission} />)
                </span>
                {p.reversed ? <span className="text-muted-foreground">{t("Admin.Money.reversed")}</span>
                  : <ReverseButton path={`/admin/bank/payouts/${p.id}/reverse`} label={t("Admin.Money.undo")} onDone={onChanged} />}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="moves-title" className="space-y-1">
        <h3 id="moves-title" className="font-semibold text-ink">{t("Admin.Money.movesTitle")}</h3>
        {movements.length === 0 ? <p className="text-muted-foreground">{t("Admin.Money.none")}</p> : (
          <ul className="divide-y divide-border">
            {movements.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-1">
                <span className={m.reversed ? "line-through" : undefined}>
                  {formatDateTime(m.created_at)} · {t(m.kind === "transfer_in" ? "Admin.Money.transferIn" : "Admin.Money.transferOut")}:{" "}
                  <Money value={m.amount} /> · {m.reason}
                </span>
                {m.reversed ? <span className="text-muted-foreground">{t("Admin.Money.reversed")}</span>
                  : <ReverseButton path={`/admin/bank/movements/${m.id}/reverse`} label={t("Admin.Money.reverse")} onDone={onChanged} />}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="checks-title" className="space-y-1">
        <h3 id="checks-title" className="font-semibold text-ink">{t("Admin.Money.checksTitle")}</h3>
        <ul className="divide-y divide-border">
          {checks.map((c) => (
            <li key={c.id} className="py-1">
              {formatDateTime(c.created_at)} · {t(c.kind === "start" ? "Admin.Money.checkStart" : "Admin.Money.checkCheck")}:{" "}
              <Money value={c.actual_balance} />
              {Number(c.difference) !== 0 && <> · <Money value={c.difference} signed tone="auto" />{c.reason ? ` · ${t(CHECK_REASONS[c.reason])}` : ""}</>}
              {c.note ? ` · ${c.note}` : ""}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
