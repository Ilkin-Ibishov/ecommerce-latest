import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { useI18n } from "@/lib/i18n/context";
import { toCents } from "../counter/payments";
import { cashPost, newClientKey, type CashPerson } from "../cash/cash-api";
import { useCashAction } from "../cash/use-cash-action";
import { bakuToday, EXPENSE_CATEGORIES, EXPENSE_CHOICES, type ExpenseCategory } from "./money-api";

// An expense (S8 AC 1-3). The owner picks cash or bank and the day; on the Kassa page a seller records only a cash
// expense paid today, naming who took the money from the till. A resend keeps the key; any change makes a new one.
// #613: the till shows the same form in a dialog (`variant="dialog"`): no card or title (the dialog has them), the amount
// first, and "Kim götürdü" opens on `defaultPerson` (the signed-in seller) when they are in the list.
export function ExpenseForm({ people, owner, onSaved, variant = "card", defaultPerson = null }: {
  people: CashPerson[]; owner: boolean; onSaved: () => void; variant?: "card" | "dialog"; defaultPerson?: string | null;
}) {
  const { t } = useI18n();
  const [category, setCategory] = useState<ExpenseCategory | "">("");
  const [amount, setAmount] = useState("");
  const [paidFrom, setPaidFrom] = useState<"cash" | "bank">("cash");
  const [spentOn, setSpentOn] = useState(bakuToday);
  const [note, setNote] = useState("");
  const [picked, setPerson] = useState<string | null>(null); // null: nobody picked yet, so the default applies
  const person = picked ?? (people.some((p) => p.id === defaultPerson) ? defaultPerson ?? "" : "");
  const [key, setKey] = useState(newClientKey);
  const { busy, message, run } = useCashAction();
  const edit = <T,>(set: (v: T) => void) => (v: T) => { set(v); setKey(newClientKey()); };
  const cents = toCents(amount);
  const today = bakuToday();
  const ready = category !== "" && cents !== null && cents > 0 && note.trim() !== "" && spentOn !== ""
    && spentOn <= today && (paidFrom === "bank" || person !== "");
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    void run(() => cashPost("/admin/expenses", {
      category, amount: (cents ?? 0) / 100, paid_from: paidFrom, spent_on: owner ? spentOn : today, note: note.trim(),
      person_id: paidFrom === "cash" ? person : null, client_key: key,
    }), () => {
      setAmount("");
      setNote("");
      setKey(newClientKey());
      onSaved();
      return { tone: "success", text: t("Admin.Money.expenseSaved") };
    });
  };
  const categoryField = (
    <Field key="category" label={t("Admin.Money.categoryLabel")} required>
      <NativeSelect name="category" value={category} onChange={(e) => edit(setCategory)(e.target.value as ExpenseCategory)}>
        <option value="">{t("Admin.Money.chooseCategory")}</option>
        {EXPENSE_CHOICES.map((c) => <option key={c} value={c}>{t(EXPENSE_CATEGORIES[c])}</option>)}
      </NativeSelect>
    </Field>
  );
  const amountField = (
    <Field key="amount" label={t("Admin.Cash.amountLabel")} required error={cents === null ? t("Admin.Cash.errAmount") : undefined}>
      <Input name="amount" type="text" inputMode="decimal" autoComplete="off" value={amount}
        onChange={(e) => edit(setAmount)(e.target.value)} />
    </Field>
  );
  const dialog = variant === "dialog";
  const fields: ReactNode[] = dialog ? [amountField, categoryField] : [categoryField, amountField];
  return (
    <form onSubmit={save} aria-labelledby={dialog ? undefined : "expense-form-title"}
      className={dialog ? "space-y-4" : "space-y-4 rounded-2xl border border-border bg-card p-4 md:p-6"}>
      {!dialog && <h2 id="expense-form-title" className="text-base font-semibold tracking-[-0.01em] text-ink">{t(owner ? "Admin.Money.expenseTitle" : "Admin.Money.cashExpenseTitle")}</h2>}
      <div className={dialog ? "grid gap-3" : "grid gap-3 sm:grid-cols-2"}>
        {fields}
        {owner && (
          <Field label={t("Admin.Money.paidFromLabel")}>
            <NativeSelect name="paid_from" value={paidFrom} onChange={(e) => edit(setPaidFrom)(e.target.value as "cash" | "bank")}>
              <option value="cash">{t("Admin.Money.paidCash")}</option>
              <option value="bank">{t("Admin.Money.paidBank")}</option>
            </NativeSelect>
          </Field>
        )}
        {owner && (
          <Field label={t("Admin.Money.spentOnLabel")} required hint={spentOn !== "" && spentOn < today ? t("Admin.Money.spentOnPastHint") : undefined}>
            <Input name="spent_on" type="date" max={today} value={spentOn} onChange={(e) => edit(setSpentOn)(e.target.value)} />
          </Field>
        )}
        {paidFrom === "cash" && (
          <Field label={t("Admin.Money.paidByLabel")} required>
            <NativeSelect name="person_id" value={person} onChange={(e) => edit(setPerson)(e.target.value)}>
              <option value="">{t("Admin.Cash.choosePerson")}</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.full_name ?? p.id}</option>)}
            </NativeSelect>
          </Field>
        )}
      </div>
      <Field label={t("Admin.Money.noteLabel")} required>
        <Textarea name="note" rows={2} maxLength={500} value={note} onChange={(e) => edit(setNote)(e.target.value)} />
      </Field>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Button type="submit" disabled={busy || !ready} className={dialog ? "w-full sm:w-auto" : undefined}>{t("Admin.Money.saveExpense")}</Button>
    </form>
  );
}
