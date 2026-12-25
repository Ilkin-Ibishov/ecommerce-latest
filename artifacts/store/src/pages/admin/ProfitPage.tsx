import { useCallback, useEffect, useState } from "react";
import { Money } from "@/components/ui/money";
import { Notice } from "@/components/ui/notice";
import { Spinner } from "@/components/ui/spinner";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { formatAzn } from "@/lib/format-money";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { cashErrorKey, cashGet, type CashPerson } from "@/components/admin/cash/cash-api";
import { fetchCourierHeld } from "@/components/admin/cash/courier-held";
import { ExpenseForm } from "@/components/admin/money/ExpenseForm";
import { ExpenseList } from "@/components/admin/money/ExpenseList";
import { ProfitCompare } from "@/components/admin/money/ProfitCompare";
import { ProfitPeriodPicker, rangeText } from "@/components/admin/money/ProfitPeriodPicker";
import { ProfitReceipt } from "@/components/admin/money/ProfitReceipt";
import { ProductsCard, SalesMoneyCard } from "@/components/admin/money/ProfitWhere";
import { comparePeriod, quickPeriod, type Period } from "@/components/admin/money/profit-period";
import type { MoneyActivity, MoneySummary } from "@/components/admin/money/money-api";
import { buildMarginDateBounds, type MarginReportResponse } from "./MarginReportPage";

const summaryOf = (p: Period) => cashGet<MoneySummary>(`/admin/money/summary?from=${p.from}&to=${p.to}`);

// "Qazanc" (Pul v2, docs/design-notes/pul-v2.md, canvas P4/P4a/P6): what the period left and where the money went, in
// sentences and a receipt, with no chart (the owner, 24.12.2026: the charts were too hard to read). Below: the
// comparison with the period before, where the sales money is, the best and loss-making product, the expense list.
export default function ProfitPage() {
  const { t } = useI18n();
  const { can, allows } = useAdminRole();
  const [period, setPeriod] = useState<Period>(() => quickPeriod("month"));
  const [summary, setSummary] = useState<MoneySummary | null>(null);
  const [before, setBefore] = useState<MoneySummary | null>(null);
  const [activity, setActivity] = useState<MoneyActivity | null>(null);
  const [margins, setMargins] = useState<MarginReportResponse | null>(null);
  const [couriersNow, setCouriersNow] = useState<number | null>(null);
  const [people, setPeople] = useState<CashPerson[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const beforePeriod = comparePeriod(period);

  const load = useCallback(() => {
    setError(null);
    setSummary(null);
    const prev = comparePeriod(period);
    summaryOf(period).then(setSummary).catch((e: unknown) => setError(t(cashErrorKey(e))));
    summaryOf(prev).then(setBefore).catch(() => setBefore(null));
    cashGet<MoneyActivity>(`/admin/money/activity?from=${period.from}&to=${period.to}`).then(setActivity).catch(() => setActivity(null));
    const b = buildMarginDateBounds(period.from, period.to);
    adminJson<MarginReportResponse>(apiUrl(`/admin/margins?${new URLSearchParams({ from: b.startIso, to: b.endIso })}`))
      .then(setMargins).catch(() => setMargins(null));
  }, [period, t]);
  useEffect(load, [load]);
  useEffect(() => {
    fetchCourierHeld().then((r) => setCouriersNow(r.items.reduce((s, c) => s + Math.round(c.total * 100), 0) / 100)).catch(() => setCouriersNow(null));
    cashGet<{ items: CashPerson[] }>("/admin/cash/people").then((r) => setPeople(r.items)).catch(() => setPeople([]));
  }, []);

  const revenue = Number(summary?.revenue ?? 0);
  const profit = Number(summary?.net_profit ?? 0);
  const diff = summary && before && Number(before.revenue) > 0 ? Math.round((profit - Number(before.net_profit)) * 100) / 100 : null;
  const best = margins?.best_contributors?.[0] ?? null;
  const worst = [...(margins?.worst_contributors ?? [])].filter((v) => Number(v.gross_margin) < 0)
    .sort((a, b) => Number(a.gross_margin) - Number(b.gross_margin))[0] ?? null;
  const canExpense = allows("counter.manage|money.out");

  return (
    <div className="space-y-5 md:space-y-6">
      <AdminPageHeader
        back={{ href: "/admin/money", label: t("Admin.Money.title") }}
        title={t("Admin.MoneyV2.profitTitle")}
        subtitle={t("Admin.MoneyV2.profitSubtitle")}
      />
      <ProfitPeriodPicker period={period} onChange={setPeriod} />
      {error && <Notice tone="danger">{error}</Notice>}
      {!summary && !error && <Spinner />}
      {summary && (
        <>
          <section aria-labelledby="profit-hero" className="d-rise space-y-2">
            <p id="profit-hero" className="text-sm text-muted-foreground">{t("Admin.MoneyV2.heroLabel").replace("{range}", rangeText(period))}</p>
            <Money value={profit} tone="auto" className="block text-[34px] font-semibold leading-tight tracking-[-0.03em] md:text-[40px]" />
            {revenue > 0 && <p className="text-ink">{t("Admin.MoneyV2.heroPer100").replace("{x}", String(Math.round((profit / revenue) * 100)))}</p>}
            {diff !== null && (
              <p className="inline-flex rounded-full bg-muted px-3 py-1 text-[13px] text-ink">
                {diff > 0 ? t("Admin.MoneyV2.heroMore").replace("{amount}", formatAzn(diff))
                  : diff < 0 ? t("Admin.MoneyV2.heroLess").replace("{amount}", formatAzn(-diff)) : t("Admin.MoneyV2.heroSame")}
              </p>
            )}
          </section>
          {summary.lines_without_cost > 0 && (
            <Notice tone="warning">{t("Admin.Money.linesWithoutCost").replace("{n}", String(summary.lines_without_cost))}</Notice>
          )}
          <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
            <ProfitReceipt summary={summary} onAddExpense={canExpense ? () => setExpenseOpen(true) : undefined} />
            <div className="min-w-0 space-y-5">
              {before && <ProfitCompare now={summary} before={before} beforePeriod={beforePeriod} />}
              <SalesMoneyCard summary={summary} couriersNow={couriersNow} />
              <ProductsCard best={best} worst={worst} />
            </div>
          </div>
          {activity && activity.expenses.length > 0 && <ExpenseList rows={activity.expenses} onChanged={load} />}
        </>
      )}
      {canExpense && (
        <BottomSheet open={expenseOpen} onOpenChange={setExpenseOpen} title={t("Admin.Money.addExpense")}>
          <ExpenseForm variant="dialog" people={people} owner={can("money.out")} onSaved={load} />
        </BottomSheet>
      )}
    </div>
  );
}
