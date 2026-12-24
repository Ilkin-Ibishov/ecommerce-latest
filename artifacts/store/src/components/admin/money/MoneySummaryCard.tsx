import { Money } from "@/components/ui/money";
import { Notice } from "@/components/ui/notice";
import { useI18n } from "@/lib/i18n/context";
import type { TranslationKey } from "@/lib/i18n/messages";
import { EXPENSE_CATEGORIES, MONEY_IN_KEYS, REFUND_KEYS, type ExpenseCategory, type MoneySummary } from "./money-api";

// The period's profit (S8 AC 11-13): revenue, cost of goods kept on each sale, gross, expenses by category, bank
// commission (received and estimated) and net; returns posted in the period take refunded goods and fees out of
// revenue; then the money that came in, by how it was paid, and the money given back on returns.
export function MoneySummaryCard({ summary }: { summary: MoneySummary }) {
  const { t } = useI18n();
  // Pul audit 2026-12-24: a 0 line (no delivery fees, no commission yet) is left out; totals always show.
  const row = (label: TranslationKey | string, value: number, opts: { strong?: boolean; minus?: boolean; raw?: boolean } = {}) =>
    !opts.strong && Number(value) === 0 ? null : (
    <div key={label} className="contents">
      <dt className={opts.strong ? "font-semibold text-ink" : "text-text-2"}>{opts.raw ? label : t(label as TranslationKey)}</dt>
      <dd className={opts.strong ? "border-b border-border pb-2 text-right font-semibold" : "text-right text-ink"}>
        <Money value={opts.minus ? -value : value} tone={opts.strong ? "auto" : "ink"} />
      </dd>
    </div>
  );
  const categories = Object.keys(summary.expenses) as ExpenseCategory[];
  const inKeys = Object.keys(summary.money_in);
  const backKeys = Object.keys(summary.refunds ?? {});
  return (
    <section aria-labelledby="money-profit-title" className="space-y-4 rounded-2xl border border-border bg-card p-4 md:p-6 text-sm">
      <h2 id="money-profit-title" className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Money.profitTitle")}</h2>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2">
        {row("Admin.Money.tillRevenue", summary.till.revenue)}
        {row("Admin.Money.onlineGoods", summary.online.goods)}
        {row("Admin.Money.deliveryFees", summary.online.delivery_fees)}
        {summary.returns?.goods > 0 && row("Admin.Money.returnedGoods", summary.returns.goods, { minus: true })}
        {summary.returns?.delivery_fees > 0 && row("Admin.Money.returnedFees", summary.returns.delivery_fees, { minus: true })}
        {row("Admin.Money.revenue", summary.revenue, { strong: true })}
        {row("Admin.Money.cogs", summary.cogs, { minus: true })}
        {row("Admin.Money.grossProfit", summary.gross_profit, { strong: true })}
        {categories.map((c) => row(EXPENSE_CATEGORIES[c] ?? c, summary.expenses[c] ?? 0, { minus: true }))}
        {row("Admin.Money.commissionActual", summary.commission_actual, { minus: true })}
        {row("Admin.Money.commissionEstimated", summary.commission_estimated, { minus: true })}
        {row("Admin.Money.netProfit", summary.net_profit, { strong: true })}
      </dl>
      {summary.lines_without_cost > 0 && (
        <Notice tone="warning">{t("Admin.Money.linesWithoutCost").replace("{n}", String(summary.lines_without_cost))}</Notice>
      )}
      <h3 className="border-t border-border pt-4 font-semibold text-ink">{t("Admin.Money.moneyInTitle")}</h3>
      {inKeys.length === 0 ? <p className="text-muted-foreground">{t("Admin.Money.nothingIn")}</p> : (
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2">
          {inKeys.map((k) => row(k in MONEY_IN_KEYS ? MONEY_IN_KEYS[k as keyof typeof MONEY_IN_KEYS] : k, summary.money_in[k],
            { raw: !(k in MONEY_IN_KEYS) }))}
        </dl>
      )}
      {backKeys.length > 0 && (
        <>
          <h3 className="border-t border-border pt-4 font-semibold text-ink">{t("Admin.Money.moneyBackTitle")}</h3>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2">
            {backKeys.map((k) => row(k in REFUND_KEYS ? REFUND_KEYS[k as keyof typeof REFUND_KEYS] : k, summary.refunds[k],
              { raw: !(k in REFUND_KEYS), minus: true }))}
          </dl>
        </>
      )}
    </section>
  );
}
