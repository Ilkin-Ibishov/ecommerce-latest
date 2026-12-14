import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect } from "@/components/ui/input";
import { Money } from "@/components/ui/money";
import { Notice } from "@/components/ui/notice";
import { useI18n } from "@/lib/i18n/context";
import { cashPost } from "../cash/cash-api";
import { useCashAction } from "../cash/use-cash-action";
import { CHECK_REASONS, type CheckReason } from "./money-api";

const AMOUNT = /^-?\d+([.,]\d{1,2})?$/;

// Type the balance the bank app shows (S8 AC 10). A difference from the expected balance needs a reason; the check
// then becomes the base the next expected balance starts from.
export function BankCheckForm({ expected, onSaved }: { expected: number; onSaved: () => void }) {
  const { t } = useI18n();
  const [actual, setActual] = useState("");
  const [reason, setReason] = useState<CheckReason | "">("");
  const [note, setNote] = useState("");
  const { busy, message, run } = useCashAction();
  const valid = AMOUNT.test(actual.trim());
  const cents = valid ? Math.round(Number(actual.trim().replace(",", ".")) * 100) : null;
  const diff = cents === null ? null : (cents - Math.round(expected * 100)) / 100;
  const ready = cents !== null && (diff === 0 || reason !== "");
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    void run(() => cashPost("/admin/bank/checks", {
      actual_balance: (cents ?? 0) / 100, reason: diff === 0 ? null : reason, note: note.trim() === "" ? null : note.trim(),
    }), () => {
      setActual("");
      setReason("");
      setNote("");
      onSaved();
      return { tone: "success", text: t("Admin.Money.checkSaved") };
    });
  };
  return (
    <form onSubmit={save} aria-labelledby="bank-check-title" className="space-y-3 rounded-2xl border border-border p-4 md:p-5">
      <h3 id="bank-check-title" className="font-semibold text-ink">{t("Admin.Money.bankCheckTitle")}</h3>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("Admin.Money.bankBalanceLabel")} required
          error={actual.trim() !== "" && !valid ? t("Admin.Cash.errAmount") : undefined}>
          <Input name="actual_balance" type="text" inputMode="decimal" autoComplete="off" value={actual} onChange={(e) => setActual(e.target.value)} />
        </Field>
        {diff !== null && diff !== 0 && (
          <Field label={t("Admin.Money.differenceReason")} required>
            <NativeSelect name="reason" value={reason} onChange={(e) => setReason(e.target.value as CheckReason)}>
              <option value="">{t("Admin.Money.chooseReason")}</option>
              {(Object.keys(CHECK_REASONS) as CheckReason[]).map((r) => <option key={r} value={r}>{t(CHECK_REASONS[r])}</option>)}
            </NativeSelect>
          </Field>
        )}
        <Field label={t("Admin.Money.noteLabel")}>
          <Input name="note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      {diff !== null && (
        <p className="text-sm" aria-live="polite">{t("Admin.Money.checkDifference")}: <Money value={diff} signed tone="auto" /></p>
      )}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Button type="submit" disabled={busy || !ready}>{t("Admin.Money.saveCheck")}</Button>
    </form>
  );
}
