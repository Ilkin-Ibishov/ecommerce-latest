import { SegmentedControl } from "@/components/ui/segmented-control";
import { useI18n } from "@/lib/i18n/context";
import { DebtCustomerBox } from "./DebtCustomerBox";
import { LEG_LABEL_KEYS, SplitPaymentEditor } from "./SplitPaymentEditor";
import { PAYMENT_CHOICES, type PaymentChoice, type PaymentProblem } from "./payments";
import type { TillPayment } from "./useTillPayment";

const PROBLEM_KEYS: Record<Exclude<PaymentProblem, null>, string> = {
  split_bad_amount: "Admin.Counter.splitBadAmount",
  split_one_leg: "Admin.Counter.splitOneLeg",
  split_sum: "Admin.Counter.splitSum",
  customer_required: "Admin.Counter.customerRequiredHint",
};

export const choiceLabelKey = (c: PaymentChoice) => (c === "split" ? "Admin.Counter.paymentSplit" : LEG_LABEL_KEYS[c]);

// Method buttons (cash, card, card to card, debt, split) and what each needs before Complete (S6 AC 1-6).
export function TillPaymentSection({ till, total, overridesLimits, disabled }: {
  till: TillPayment;
  total: number;
  overridesLimits: boolean;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const showProblem = till.problem !== null && till.problem !== "customer_required";
  return (
    <div className="space-y-2">
      <SegmentedControl
        aria-label={t("Admin.Counter.paymentMethod")}
        options={PAYMENT_CHOICES.map((c) => ({ value: c, label: t(choiceLabelKey(c)) }))}
        value={till.choice}
        onValueChange={till.setChoice}
        disabled={disabled}
        columns={3}
      />
      {till.choice === "split" && (
        <SplitPaymentEditor total={total} split={till.split} onChange={till.setSplit} disabled={disabled} />
      )}
      {till.needsCustomer && (
        <DebtCustomerBox customer={till.customer} onCustomerChange={till.setCustomer}
          debtAmount={till.debtAmount} overridesLimits={overridesLimits} disabled={disabled} />
      )}
      {showProblem && <p className="text-xs text-destructive">{t(PROBLEM_KEYS[till.problem!])}</p>}
    </div>
  );
}
