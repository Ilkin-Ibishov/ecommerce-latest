import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { useI18n } from "@/lib/i18n/context";
import { toCents } from "../counter/payments";
import { cashPost, newClientKey } from "../cash/cash-api";
import { useCashAction } from "../cash/use-cash-action";

// Money the owner moves into or out of the bank account (S8 AC 9), with a reason.
export function BankMovementForm({ onSaved }: { onSaved: () => void }) {
  const { t } = useI18n();
  const [kind, setKind] = useState<"transfer_out" | "transfer_in">("transfer_out");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [key, setKey] = useState(newClientKey);
  const { busy, message, run } = useCashAction();
  const edit = <T,>(set: (v: T) => void) => (v: T) => { set(v); setKey(newClientKey()); };
  const cents = toCents(amount);
  const ready = cents !== null && cents > 0 && reason.trim() !== "";
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    void run(() => cashPost("/admin/bank/movements", { kind, amount: (cents ?? 0) / 100, reason: reason.trim(), client_key: key }), () => {
      setAmount("");
      setReason("");
      setKey(newClientKey());
      onSaved();
      return { tone: "success", text: t("Admin.Money.movementSaved") };
    });
  };
  return (
    <form onSubmit={save} aria-labelledby="bank-move-title" className="space-y-3 rounded-2xl border border-border p-4 md:p-5">
      <h3 id="bank-move-title" className="font-semibold text-ink">{t("Admin.Money.bankMoveTitle")}</h3>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("Admin.Money.moveKindLabel")}>
          <NativeSelect name="kind" value={kind} onChange={(e) => edit(setKind)(e.target.value as "transfer_out" | "transfer_in")}>
            <option value="transfer_out">{t("Admin.Money.transferOut")}</option>
            <option value="transfer_in">{t("Admin.Money.transferIn")}</option>
          </NativeSelect>
        </Field>
        <Field label={t("Admin.Cash.amountLabel")} required error={cents === null ? t("Admin.Cash.errAmount") : undefined}>
          <Input name="amount" type="text" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => edit(setAmount)(e.target.value)} />
        </Field>
        <Field label={t("Admin.Cash.movementReason")} required>
          <Input name="reason" maxLength={500} value={reason} onChange={(e) => edit(setReason)(e.target.value)} />
        </Field>
      </div>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Button type="submit" disabled={busy || !ready}>{t("Admin.Money.saveMovement")}</Button>
    </form>
  );
}
