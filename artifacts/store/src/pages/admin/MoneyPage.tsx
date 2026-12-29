import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { Button, dButtonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Spinner } from "@/components/ui/spinner";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { cn } from "@/lib/utils";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { cashErrorKey, cashGet, type CashPerson } from "@/components/admin/cash/cash-api";
import { AttentionList } from "@/components/admin/money/AttentionList";
import { BankPanel } from "@/components/admin/money/BankPanel";
import { CardToCardCard } from "@/components/admin/money/CardToCardCard";
import { ExpenseForm } from "@/components/admin/money/ExpenseForm";
import { MonthCard } from "@/components/admin/money/MonthCard";
import { WhereMoneyCard } from "@/components/admin/money/WhereMoneyCard";
import { useMoneyPlaces } from "@/components/admin/money/money-places";
import {
  monthSoFar, sameDaysLastMonth, type MoneyActivity, type MoneySummary,
} from "@/components/admin/money/money-api";

// "Pul" (S8, docs/archive/tasks/s8-money-page.md; Pul v2, docs/design-notes/pul-v2.md): what needs the owner, where
// the money is and what this month has earned; forms open from buttons; any period lives on Qazanc
// (/admin/money/profit); the bank account stays at the bottom (#bank) until it gets its own tab.
export default function MoneyPage() {
  const { t } = useI18n();
  // #541: expenses follow POST /admin/expenses (counter.manage|money.out); any date and source need money.out.
  const { can, allows } = useAdminRole();
  const [activity, setActivity] = useState<MoneyActivity | null>(null);
  const [month, setMonth] = useState<MoneySummary | null>(null);
  const [lastMonth, setLastMonth] = useState<MoneySummary | null>(null);
  const [people, setPeople] = useState<CashPerson[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const places = useMoneyPlaces(nonce);

  // The bank panel lists this month's payouts, moves and checks.
  const load = useCallback(() => {
    setError(null);
    const m = monthSoFar();
    cashGet<MoneyActivity>(`/admin/money/activity?from=${m.from}&to=${m.to}`).then(setActivity)
      .catch((e: unknown) => setError(t(cashErrorKey(e))));
  }, [t]);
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
        <MonthCard month={month} lastMonth={lastMonth} />
      </div>
      <CardToCardCard summary={month} />
      {places.bank && <div id="bank" className="scroll-mt-20"><BankPanel bank={places.bank} activity={activity} onChanged={changed} /></div>}
    </div>
  );
}
