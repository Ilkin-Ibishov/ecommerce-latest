import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { useI18n } from "@/lib/i18n/context";
import { toCents } from "../counter/payments";
import { cashPost } from "../cash/cash-api";
import { useCashAction } from "../cash/use-cash-action";

// Start the bank once with the balance the bank app shows now (S8 AC 4). Card money from the 5 days before is
// still listed as on its way; anything older is taken as already in this balance.
export function BankStart({ onStarted }: { onStarted: () => void }) {
  const { t } = useI18n();
  const [balance, setBalance] = useState("");
  const { busy, message, run } = useCashAction();
  const cents = toCents(balance);
  const ready = balance.trim() !== "" && cents !== null;
  const start = (e: FormEvent) => {
    e.preventDefault();
    if (ready) void run(() => cashPost("/admin/bank/start", { balance: (cents ?? 0) / 100 }), () => { onStarted(); return null; });
  };
  return (
    <form onSubmit={start} aria-labelledby="bank-start-title" className="space-y-3 rounded-2xl border border-border bg-card p-4 md:p-6">
      <h2 id="bank-start-title" className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Money.bankStartTitle")}</h2>
      <p className="text-sm text-muted-foreground">{t("Admin.Money.bankStartHint")}</p>
      <Field label={t("Admin.Money.bankBalanceLabel")} required error={cents === null ? t("Admin.Cash.errAmount") : undefined}>
        <Input name="balance" type="text" inputMode="decimal" autoComplete="off" value={balance} onChange={(e) => setBalance(e.target.value)} />
      </Field>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Button type="submit" disabled={busy || !ready}>{t("Admin.Money.bankStartButton")}</Button>
    </form>
  );
}
