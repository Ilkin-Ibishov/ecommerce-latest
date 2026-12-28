import { Money } from "@/components/ui/money";
import { useI18n } from "@/lib/i18n/context";
import { EXPENSE_CATEGORIES, type ExpenseCategory, type MoneySummary } from "./money-api";

// "Pul hara getdi" (canvas P4/P6): the period as a receipt, no chart. Sales, then what came off them, then what was
// left. The lines add up: net_profit = revenue − cogs − expenses − written-off debt (#782) − bank commission (received
// and estimated).
export function ProfitReceipt({ summary, onAddExpense }: { summary: MoneySummary; onAddExpense?: () => void }) {
  const { t } = useI18n();
  const commission = Number(summary.commission_actual) + Number(summary.commission_estimated);
  const debtWrittenOff = Number(summary.debt_written_off ?? 0);
  const categories = (Object.keys(summary.expenses) as ExpenseCategory[])
    .filter((c) => Number(summary.expenses[c] ?? 0) !== 0)
    .sort((a, b) => Number(summary.expenses[b]) - Number(summary.expenses[a]));
  const line = "flex items-baseline justify-between gap-3 py-2";
  return (
    <section aria-labelledby="profit-went-title" className="d-rise rounded-2xl bg-muted p-4 text-sm md:p-6">
      <h2 id="profit-went-title" className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.MoneyV2.wentTitle")}</h2>
      <dl className="mt-2 divide-y divide-border">
        <div className={line}><dt className="text-ink">{t("Admin.MoneyV2.rcSales")}</dt><dd><Money value={summary.revenue} className="font-semibold text-ink" /></dd></div>
        <div className={line}><dt className="text-ink">{t("Admin.MoneyV2.rcCogs")}</dt><dd><Money value={-Number(summary.cogs)} className="text-ink" /></dd></div>
        <div className="py-2">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-ink">{t("Admin.MoneyV2.rcExpenses")}</dt>
            <dd><Money value={-Number(summary.expenses_total)} className="text-ink" /></dd>
          </div>
          {categories.length > 0 && (
            <ul className="mt-1 space-y-0.5 pl-3 text-[13px] text-muted-foreground">
              {categories.map((c) => (
                <li key={c} className="flex justify-between gap-3"><span>{EXPENSE_CATEGORIES[c] ? t(EXPENSE_CATEGORIES[c]) : c}</span><Money value={summary.expenses[c]} /></li>
              ))}
            </ul>
          )}
        </div>
        {debtWrittenOff !== 0 && (
          <div className={line}><dt className="text-ink">{t("Admin.MoneyV2.rcDebtWrittenOff")}</dt><dd><Money value={-debtWrittenOff} className="text-ink" /></dd></div>
        )}
        {commission !== 0 && (
          <div className={line}><dt className="text-ink">{t("Admin.MoneyV2.rcCommission")}</dt><dd><Money value={-commission} className="text-ink" /></dd></div>
        )}
        <div className={line}>
          <dt className="font-semibold text-ink">{t("Admin.MoneyV2.rcLeft")}</dt>
          <dd><Money value={summary.net_profit} tone="auto" className="text-base font-semibold" /></dd>
        </div>
      </dl>
      {onAddExpense && (
        <button type="button" onClick={onAddExpense} className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-ink underline underline-offset-4 md:min-h-9">
          + {t("Admin.Money.addExpense")}
        </button>
      )}
    </section>
  );
}
