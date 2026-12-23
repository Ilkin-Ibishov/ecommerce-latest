import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/context";
import { SPLIT_METHODS, splitRemaining, toCents, type LegMethod, type SplitAmounts } from "./payments";

export const LEG_LABEL_KEYS: Record<LegMethod, string> = {
  cash: "Admin.Counter.paymentCash",
  card: "Admin.Counter.paymentCard",
  installment: "Admin.Counter.paymentInstallment",
  card_to_card: "Admin.Counter.paymentCardToCard",
  debt: "Admin.Counter.paymentDebt",
};

// The amounts of a split payment (S6 AC 3): one box per method, the rest shown as the seller types.
export function SplitPaymentEditor({ total, split, onChange, disabled }: {
  total: number;
  split: SplitAmounts;
  onChange: (next: SplitAmounts) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const remaining = splitRemaining(total, split);
  return (
    <fieldset className="space-y-2 rounded-lg border border-border p-2.5 text-sm" disabled={disabled}>
      <legend className="px-1 text-xs font-semibold uppercase text-muted-foreground">{t("Admin.Counter.splitTitle")}</legend>
      <div className="grid grid-cols-2 gap-2">
        {SPLIT_METHODS.map((m) => (
          <Field key={m} label={t(LEG_LABEL_KEYS[m])}
            error={toCents(split[m]) === null ? t("Admin.Counter.splitBadAmount") : undefined}>
            <Input type="text" inputMode="decimal" autoComplete="off" placeholder="0.00" value={split[m] ?? ""}
              onChange={(e) => onChange({ ...split, [m]: e.target.value })} className="text-right tabular-nums" />
          </Field>
        ))}
      </div>
      <p role="status" aria-live="polite" className={`flex justify-between font-medium ${remaining === 0 ? "text-green-700" : "text-destructive"}`}>
        <span>{remaining >= 0 ? t("Admin.Counter.splitRemaining") : t("Admin.Counter.splitOver")}</span>
        <span className="tabular-nums">{Math.abs(remaining).toFixed(2)} AZN</span>
      </p>
    </fieldset>
  );
}
