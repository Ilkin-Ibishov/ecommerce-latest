import { Money } from "@/components/ui/money";
import { formatAzn } from "@/lib/format-money";
import { useI18n } from "@/lib/i18n/context";
import type { MoneySummary } from "./money-api";

// "Bu ay" (Pul v2, docs/design-notes/pul-v2.md): three numbers and two plain sentences, no chart. The owner reads what
// came in, what went out and what was left, then how much of every 100 AZN stayed and how this compares with the same
// days of last month. The link opens the detailed report below (any period, the expense list, money in by day).
export function MonthCard({ month, lastMonth, detailsId }: {
  month: MoneySummary | null; lastMonth: MoneySummary | null; detailsId: string;
}) {
  const { t } = useI18n();
  if (!month) return null;
  const revenue = Number(month.revenue);
  const profit = Number(month.net_profit);
  const diff = lastMonth ? Math.round((profit - Number(lastMonth.net_profit)) * 100) / 100 : null;
  const compare = diff === null ? null
    : diff > 0 ? t("Admin.MoneyV2.monthMore").replace("{amount}", formatAzn(diff))
    : diff < 0 ? t("Admin.MoneyV2.monthLess").replace("{amount}", formatAzn(-diff))
    : t("Admin.MoneyV2.monthSame");
  const cells = [
    { key: "sales", label: t("Admin.MoneyV2.monthSales"), value: revenue },
    { key: "expenses", label: t("Admin.MoneyV2.monthExpenses"), value: Number(month.expenses_total) },
    { key: "profit", label: t("Admin.MoneyV2.monthProfit"), value: profit },
  ];
  return (
    <section aria-labelledby="money-month-title" className="d-rise rounded-2xl bg-muted p-4 text-sm md:p-6">
      <h2 id="money-month-title" className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.MoneyV2.monthTitle")}</h2>
      <dl className="mt-3 grid grid-cols-3 gap-3">
        {cells.map((c) => (
          <div key={c.key} className="min-w-0">
            <dt className="text-[13px] text-muted-foreground">{c.label}</dt>
            <dd><Money value={c.value} className={c.key === "profit"
              ? "text-[20px] font-semibold leading-tight tracking-[-0.02em] text-ink" : "font-semibold text-ink"} /></dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 space-y-1 text-ink">
        {revenue > 0
          ? <p>{t("Admin.MoneyV2.monthPer100").replace("{x}", String(Math.round((profit / revenue) * 100)))}</p>
          : <p className="text-muted-foreground">{t("Admin.MoneyV2.monthNoSales")}</p>}
        {compare && revenue > 0 && <p className="text-muted-foreground">{compare}</p>}
      </div>
      {/* A fragment does not open a closed <details>, so the click opens it before the page jumps there. */}
      <a href={`#${detailsId}`} onClick={() => {
        const el = document.getElementById(detailsId);
        if (el instanceof HTMLDetailsElement) el.open = true;
      }} className="mt-3 inline-flex min-h-11 items-center text-sm font-medium text-ink underline underline-offset-4 md:min-h-9">
        {t("Admin.MoneyV2.monthOpenDetails")}
      </a>
    </section>
  );
}
