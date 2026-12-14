import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { useI18n } from "@/lib/i18n/context";
import { cashGet } from "@/components/admin/cash/cash-api";
import { useCashAction } from "@/components/admin/cash/use-cash-action";
import { moneyPut, type BankState } from "@/components/admin/money/money-api";

const RATE = /^\d{1,2}([.,]\d{1,2})?$/;

// The card commission rate the bank takes (S8 AC 5, rules §6): 0 to 10 %, used for the estimate on card money not
// received yet. The real commission comes from each payout.
export default function BankSettingsSection() {
  const { t } = useI18n();
  const [rate, setRate] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const { busy, message, run } = useCashAction();
  // A failed load shows an error and no form, so a save can never overwrite the real rate with a guess.
  useEffect(() => {
    cashGet<BankState>("/admin/bank").then((b) => setRate(String(b.commission_pct ?? 0))).catch(() => setFailed(true));
  }, []);
  if (failed) return <Notice tone="danger" className="mt-6">{t("Admin.Money.rateLoadError")}</Notice>;
  if (rate === null) return null;
  const value = RATE.test(rate.trim()) ? Number(rate.trim().replace(",", ".")) : NaN;
  const bad = !(value >= 0 && value <= 10);
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!bad) void run(() => moneyPut("/admin/bank/settings", { commission_pct: value }), () => ({ tone: "success", text: t("Admin.Money.rateSaved") }));
  };
  return (
    <form onSubmit={save} aria-labelledby="bank-settings-title" className="mt-6 space-y-3 rounded-lg border border-border p-4">
      <h2 id="bank-settings-title" className="text-base font-semibold">{t("Admin.Money.rateTitle")}</h2>
      <Field label={t("Admin.Money.rateLabel")} hint={t("Admin.Money.rateHint")} error={bad ? t("Admin.Money.errRate") : undefined}>
        <Input name="commission_pct" type="text" inputMode="decimal" autoComplete="off" value={rate} onChange={(e) => setRate(e.target.value)} className="max-w-32" />
      </Field>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Button type="submit" disabled={busy || bad}>{t("Admin.Money.saveRate")}</Button>
    </form>
  );
}
