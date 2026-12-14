import { Money } from "@/components/ui/money";
import { useI18n } from "@/lib/i18n/context";
import { formatDate } from "@/lib/format-date";
import { MONEY_IN_KEYS, type MoneyInDay } from "./money-api";

// Money in per day (S8 AC 7, 12): one row per Baku day of the period, one column per way of paying, kartdan karta
// included. Only the ways that took money in the period get a column.
export function MoneyInByDay({ days }: { days: MoneyInDay[] }) {
  const { t } = useI18n();
  if (days.length === 0) return null;
  const methods = (Object.keys(MONEY_IN_KEYS) as (keyof typeof MONEY_IN_KEYS)[])
    .filter((m) => days.some((d) => d.by_method[m]));
  return (
    <div tabIndex={0} role="region" aria-labelledby="money-by-day-caption" className="overflow-x-auto rounded-lg border border-border p-4">
      <table className="w-full text-sm">
        <caption id="money-by-day-caption" className="pb-2 text-left text-base font-semibold">{t("Admin.Money.moneyByDayTitle")}</caption>
        <thead>
          <tr className="border-b border-border text-left">
            <th scope="col" className="py-1">{t("Admin.Money.dayLabel")}</th>
            {methods.map((m) => <th key={m} scope="col" className="text-right">{t(MONEY_IN_KEYS[m])}</th>)}
          </tr>
        </thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.day} className="border-b border-border">
              <th scope="row" className="py-1 font-normal">{formatDate(d.day)}</th>
              {methods.map((m) => (
                <td key={m} className="text-right">{d.by_method[m] ? <Money value={d.by_method[m] ?? 0} /> : "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
