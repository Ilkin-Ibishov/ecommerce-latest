import { Money } from "@/components/ui/money";
import { MobileRows } from "@/components/admin/MobileRows";
import { usePhoneLayout } from "@/lib/hooks/usePhoneLayout";
import { useI18n } from "@/lib/i18n/context";
import { formatDate } from "@/lib/format-date";
import { MONEY_IN_KEYS, type MoneyInDay } from "./money-api";

// Money in per day (S8 AC 7, 12): one row per Baku day of the period, one column per way of paying, kartdan karta
// included. Only the ways that took money in the period get a column.
export function MoneyInByDay({ days }: { days: MoneyInDay[] }) {
  const { t } = useI18n();
  const phone = usePhoneLayout();
  if (days.length === 0) return null;
  const methods = (Object.keys(MONEY_IN_KEYS) as (keyof typeof MONEY_IN_KEYS)[])
    .filter((m) => days.some((d) => d.by_method[m]));
  // Phones: a day is one row, its total on the right and each way of paying small under the date (Pul audit 2026-12-24).
  if (phone) {
    return (
      <section aria-labelledby="money-by-day-title" className="rounded-2xl border border-border bg-card p-4">
        <h2 id="money-by-day-title" className="pb-3 text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Money.moneyByDayTitle")}</h2>
        <MobileRows rows={days} getRowKey={(d) => d.day} render={(d) => ({
          title: formatDate(d.day),
          amount: <Money value={methods.reduce((s, m) => s + Math.round(Number(d.by_method[m] ?? 0) * 100), 0) / 100} />,
          meta: methods.filter((m) => d.by_method[m]).map((m) => <>{t(MONEY_IN_KEYS[m])} <Money value={d.by_method[m] ?? 0} /></>),
        })} />
      </section>
    );
  }
  return (
    <div tabIndex={0} role="region" aria-labelledby="money-by-day-caption" className="admin-scroll-x overflow-x-auto rounded-2xl border border-border bg-card p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:p-6">
      <table className="w-full text-sm">
        <caption id="money-by-day-caption" className="pb-3 text-left text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Money.moneyByDayTitle")}</caption>
        <thead>
          <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
            <th scope="col" className="whitespace-nowrap py-2 pr-3 font-medium">{t("Admin.Money.dayLabel")}</th>
            {methods.map((m) => <th key={m} scope="col" className="whitespace-nowrap py-2 pl-4 text-right font-medium">{t(MONEY_IN_KEYS[m])}</th>)}
          </tr>
        </thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.day} className="border-b border-border last:border-0">
              <th scope="row" className="whitespace-nowrap py-2.5 pr-3 font-normal text-text-2">{formatDate(d.day)}</th>
              {methods.map((m) => (
                <td key={m} className="whitespace-nowrap pl-4 text-right text-ink">{d.by_method[m] ? <Money value={d.by_method[m] ?? 0} /> : "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
