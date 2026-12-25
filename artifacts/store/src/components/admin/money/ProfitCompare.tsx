import { formatAzn } from "@/lib/format-money";
import { useI18n } from "@/lib/i18n/context";
import type { TranslationKey } from "@/lib/i18n/messages";
import { EXPENSE_CATEGORIES, type ExpenseCategory, type MoneySummary } from "./money-api";
import { pctChange, type Period } from "./profit-period";
import { rangeText } from "./ProfitPeriodPicker";

// "Əvvəlki dövrlə müqayisə" (canvas P4/P6): three sentences, sales, expenses and profit, each with the two amounts, and
// the expense that grew most. No chart: the owner reads "Satış 12% artıb" faster than a pair of bars.
export function ProfitCompare({ now, before, beforePeriod }: { now: MoneySummary; before: MoneySummary; beforePeriod: Period }) {
  const { t } = useI18n();
  const sentence = (whatKey: TranslationKey, a: number, b: number) => {
    const pct = pctChange(a, b);
    const what = t(whatKey);
    const head = pct === null || pct === 0
      ? t("Admin.MoneyV2.cmpFlat").replace("{what}", what)
      : t(pct > 0 ? "Admin.MoneyV2.cmpUp" : "Admin.MoneyV2.cmpDown").replace("{what}", what).replace("{pct}", String(Math.abs(pct)));
    return { head: pct === null && a !== b ? what : head, detail: t("Admin.MoneyV2.cmpDetail").replace("{now}", formatAzn(a)).replace("{before}", formatAzn(b)) };
  };
  const grew = (Object.keys(EXPENSE_CATEGORIES) as ExpenseCategory[])
    .map((c) => ({ c, d: Number(now.expenses[c] ?? 0) - Number(before.expenses[c] ?? 0) }))
    .filter((x) => x.d > 0).sort((a, b) => b.d - a.d)[0];
  const rows: { key: string; head: string; detail: string; extra?: string | null }[] = [
    { key: "sales", ...sentence("Admin.MoneyV2.rcSales", Number(now.revenue), Number(before.revenue)) },
    { key: "expenses", ...sentence("Admin.MoneyV2.rcExpenses", Number(now.expenses_total), Number(before.expenses_total)),
      extra: grew ? t("Admin.MoneyV2.cmpMostUp").replace("{category}", t(EXPENSE_CATEGORIES[grew.c]).toLocaleLowerCase()) : null },
    { key: "profit", ...sentence("Admin.MoneyV2.monthProfit", Number(now.net_profit), Number(before.net_profit)) },
  ];
  return (
    <section aria-labelledby="profit-compare-title" className="d-rise rounded-2xl bg-muted p-4 text-sm md:p-6">
      <h2 id="profit-compare-title" className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.MoneyV2.cmpTitle")}</h2>
      <p className="text-[13px] text-muted-foreground">{t("Admin.MoneyV2.cmpWith").replace("{range}", rangeText(beforePeriod))}</p>
      {Number(before.revenue) === 0 ? <p className="mt-3 text-muted-foreground">{t("Admin.MoneyV2.cmpNoPrev")}</p> : (
        <ul className="mt-2 divide-y divide-border">
          {rows.map((r) => (
            <li key={r.key} className="py-2">
              <span className="block font-semibold text-ink">{r.head}</span>
              <span className="block text-[13px] text-muted-foreground">{r.detail}{r.extra ? ` · ${r.extra}` : ""}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
