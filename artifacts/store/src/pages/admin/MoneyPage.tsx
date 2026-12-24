import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { ChevronDown } from "lucide-react";
import { Button, dButtonVariants } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Spinner } from "@/components/ui/spinner";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { cn } from "@/lib/utils";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { MoneyTiles } from "@/components/admin/sell-ui/MoneyTiles";
import { cashErrorKey, cashGet, type CashPerson } from "@/components/admin/cash/cash-api";
import { AttentionList } from "@/components/admin/money/AttentionList";
import { BankPanel } from "@/components/admin/money/BankPanel";
import { ExpenseForm } from "@/components/admin/money/ExpenseForm";
import { ExpenseList } from "@/components/admin/money/ExpenseList";
import { MonthCard } from "@/components/admin/money/MonthCard";
import { MoneySummaryCard } from "@/components/admin/money/MoneySummaryCard";
import { MoneyInByDay } from "@/components/admin/money/MoneyInByDay";
import { WhereMoneyCard } from "@/components/admin/money/WhereMoneyCard";
import { useMoneyPlaces } from "@/components/admin/money/money-places";
import {
  lastDays, monthSoFar, sameDaysLastMonth, type MoneyActivity, type MoneySummary,
} from "@/components/admin/money/money-api";

const DETAILS_ID = "money-details";

// "Pul" (S8, docs/archive/tasks/s8-money-page.md; Pul v2, docs/design-notes/pul-v2.md): what needs the owner, where
// the money is and what this month has earned come first; forms open from buttons; any period and the expense list
// wait in "Ətraflı hesabat"; the bank account stays at the bottom (#bank) until it gets its own tab.
export default function MoneyPage() {
  const { t } = useI18n();
  // #541: expenses follow POST /admin/expenses (counter.manage|money.out); any date and source need money.out.
  const { can, allows } = useAdminRole();
  const [draft, setDraft] = useState(monthSoFar);
  const [period, setPeriod] = useState(draft);
  const [summary, setSummary] = useState<MoneySummary | null>(null);
  const [activity, setActivity] = useState<MoneyActivity | null>(null);
  const [month, setMonth] = useState<MoneySummary | null>(null);
  const [lastMonth, setLastMonth] = useState<MoneySummary | null>(null);
  const [people, setPeople] = useState<CashPerson[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const places = useMoneyPlaces(nonce);

  const load = useCallback(() => {
    setError(null);
    const q = `from=${period.from}&to=${period.to}`;
    const fail = (e: unknown) => setError(t(cashErrorKey(e)));
    cashGet<MoneySummary>(`/admin/money/summary?${q}`).then(setSummary).catch(fail);
    cashGet<MoneyActivity>(`/admin/money/activity?${q}`).then(setActivity).catch(fail);
  }, [period, t]);
  useEffect(load, [load]);
  useEffect(() => {
    const m = monthSoFar();
    const p = sameDaysLastMonth();
    cashGet<MoneySummary>(`/admin/money/summary?from=${m.from}&to=${m.to}`).then(setMonth)
      .catch((e: unknown) => setError(t(cashErrorKey(e))));
    // The comparison is a bonus: without it "Bu ay" still shows its numbers.
    cashGet<MoneySummary>(`/admin/money/summary?from=${p.from}&to=${p.to}`).then(setLastMonth).catch(() => setLastMonth(null));
  }, [nonce, t]);
  useEffect(() => {
    cashGet<{ items: CashPerson[] }>("/admin/cash/people").then((r) => setPeople(r.items)).catch(() => setPeople([]));
  }, []);
  const changed = useCallback(() => { load(); setNonce((n) => n + 1); }, [load]);

  const bad = draft.from === "" || draft.to === "" || draft.from > draft.to;
  const apply = (e: FormEvent) => {
    e.preventDefault();
    if (!bad) setPeriod(draft);
  };
  const preset = (p: { from: string; to: string }) => { setDraft(p); setPeriod(p); };
  const presets = [
    { key: "Admin.Money.presetToday", get: () => lastDays(1) },
    { key: "Admin.Money.preset7Days", get: () => lastDays(7) },
    { key: "Admin.Money.presetMonth", get: () => monthSoFar() },
  ] as const;
  const canExpense = allows("counter.manage|money.out");
  return (
    <div className="space-y-5 md:space-y-6">
      <AdminPageHeader
        title={t("Admin.Money.title")}
        subtitle={t("Admin.MoneyV2.subtitle")}
        actions={
          <>
            {can("counter.manage") && <Link href="/admin/cash" className={dButtonVariants({ variant: "outline" })}>{t("Admin.MoneyV2.countTill")}</Link>}
            {canExpense && <Button type="button" onClick={() => setExpenseOpen(true)}>{t("Admin.Money.addExpense")}</Button>}
          </>
        }
      />
      {canExpense && (
        <BottomSheet open={expenseOpen} onOpenChange={setExpenseOpen} title={t("Admin.Money.addExpense")}>
          <ExpenseForm variant="dialog" people={people} owner={can("money.out")} onSaved={changed} />
        </BottomSheet>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      <AttentionList places={places} linesWithoutCost={month?.lines_without_cost} />
      {!month && !error && <Spinner />}
      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        <WhereMoneyCard places={places} />
        <MonthCard month={month} lastMonth={lastMonth} detailsId={DETAILS_ID} />
      </div>
      <details id={DETAILS_ID} className="group scroll-mt-20 rounded-2xl border border-border bg-card">
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-2xl p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:p-6 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            <span className="block text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.MoneyV2.detailsTitle")}</span>
            <span className="block text-[13px] text-muted-foreground">{t("Admin.MoneyV2.detailsHint")}</span>
          </span>
          <ChevronDown size={18} aria-hidden="true" className="shrink-0 text-subtle transition-transform group-open:rotate-180" />
        </summary>
        <div className="space-y-5 px-4 pb-4 md:px-6 md:pb-6">
          <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-end lg:justify-between">
            <div role="group" aria-label={t("Admin.Money.presetsLabel")} className="flex w-full gap-1 rounded-[10px] bg-secondary p-1 sm:w-auto sm:self-start lg:self-end">
              {presets.map((p) => {
                const range = p.get();
                const on = range.from === period.from && range.to === period.to;
                return (
                  <button key={p.key} type="button" aria-pressed={on} onClick={() => preset(range)}
                    className={cn(
                      "d-press min-h-11 flex-1 rounded-[8px] px-3.5 text-sm transition-colors duration-[120ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-none md:min-h-9",
                      on ? "bg-background font-semibold text-ink shadow-sm" : "text-muted-foreground hover:text-ink",
                    )}>
                    {t(p.key)}
                  </button>
                );
              })}
            </div>
            <form role="search" onSubmit={apply} aria-label={t("Admin.Money.periodLabel")} className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
              <Field label={t("Admin.Money.fromLabel")}>
                <Input name="from" type="date" value={draft.from} max={draft.to} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
              </Field>
              <Field label={t("Admin.Money.toLabel")} error={bad ? t("Admin.Money.errPeriod") : undefined}>
                <Input name="to" type="date" value={draft.to} min={draft.from} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
              </Field>
              <Button type="submit" variant="outline" className="col-span-2 min-h-11 rounded-[10px] md:min-h-10" disabled={bad}>{t("Admin.Money.showPeriod")}</Button>
            </form>
          </div>
          {summary && <MoneyTiles summary={summary} />}
          {summary && <MoneySummaryCard summary={summary} />}
          {summary && <MoneyInByDay days={summary.money_in_by_day ?? []} />}
          {activity && <ExpenseList rows={activity.expenses} onChanged={changed} />}
        </div>
      </details>
      {places.bank && <div id="bank" className="scroll-mt-20"><BankPanel bank={places.bank} activity={activity} onChanged={changed} /></div>}
    </div>
  );
}
