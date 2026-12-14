import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Spinner } from "@/components/ui/spinner";
import { useI18n } from "@/lib/i18n/context";
import { cashErrorKey, cashGet, type CashPerson } from "@/components/admin/cash/cash-api";
import { BankPanel } from "@/components/admin/money/BankPanel";
import { ExpenseForm } from "@/components/admin/money/ExpenseForm";
import { ExpenseList } from "@/components/admin/money/ExpenseList";
import { MoneySummaryCard } from "@/components/admin/money/MoneySummaryCard";
import { MoneyInByDay } from "@/components/admin/money/MoneyInByDay";
import { CashNowCard } from "@/components/admin/money/CashNowCard";
import { lastDays, monthSoFar, type BankState, type MoneyActivity, type MoneySummary } from "@/components/admin/money/money-api";

// "Pul" (S8, docs/archive/tasks/s8-money-page.md): the owner's profit for a period, expenses, and the bank account.
export default function MoneyPage() {
  const { t } = useI18n();
  const [draft, setDraft] = useState(monthSoFar);
  const [period, setPeriod] = useState(draft);
  const [summary, setSummary] = useState<MoneySummary | null>(null);
  const [activity, setActivity] = useState<MoneyActivity | null>(null);
  const [bank, setBank] = useState<BankState | null>(null);
  const [people, setPeople] = useState<CashPerson[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    const q = `from=${period.from}&to=${period.to}`;
    const fail = (e: unknown) => setError(t(cashErrorKey(e)));
    cashGet<MoneySummary>(`/admin/money/summary?${q}`).then(setSummary).catch(fail);
    cashGet<MoneyActivity>(`/admin/money/activity?${q}`).then(setActivity).catch(fail);
    cashGet<BankState>("/admin/bank").then(setBank).catch(fail);
  }, [period, t]);
  useEffect(load, [load]);
  useEffect(() => {
    cashGet<{ items: CashPerson[] }>("/admin/cash/people").then((r) => setPeople(r.items)).catch(() => setPeople([]));
  }, []);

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
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{t("Admin.Money.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("Admin.Money.subtitle")}</p>
      </div>
      <div role="group" aria-label={t("Admin.Money.presetsLabel")} className="flex flex-wrap gap-2">
        {presets.map((p) => {
          const range = p.get();
          const on = range.from === period.from && range.to === period.to;
          return (
            <Button key={p.key} type="button" variant={on ? "default" : "outline"} aria-pressed={on} onClick={() => preset(range)}>
              {t(p.key)}
            </Button>
          );
        })}
      </div>
      <form role="search" onSubmit={apply} aria-label={t("Admin.Money.periodLabel")} className="flex flex-wrap items-end gap-3">
        <Field label={t("Admin.Money.fromLabel")}>
          <Input name="from" type="date" value={draft.from} max={draft.to} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
        </Field>
        <Field label={t("Admin.Money.toLabel")} error={bad ? t("Admin.Money.errPeriod") : undefined}>
          <Input name="to" type="date" value={draft.to} min={draft.from} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
        </Field>
        <Button type="submit" disabled={bad}>{t("Admin.Money.showPeriod")}</Button>
      </form>
      {error && <Notice tone="danger">{error}</Notice>}
      {!summary && !error && <Spinner />}
      {summary && <MoneySummaryCard summary={summary} />}
      {summary && <MoneyInByDay days={summary.money_in_by_day ?? []} />}
      <CashNowCard refresh={summary} />
      <ExpenseForm people={people} owner onSaved={load} />
      {activity && <ExpenseList rows={activity.expenses} onChanged={load} />}
      {bank && <BankPanel bank={bank} activity={activity} onChanged={load} />}
    </div>
  );
}
