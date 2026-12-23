import { SegmentedControl } from "@/components/ui/segmented-control";
import { useI18n } from "@/lib/i18n/context";
import { DebtCustomerBox } from "./DebtCustomerBox";
import { LEG_LABEL_KEYS, SplitPaymentEditor } from "./SplitPaymentEditor";
import { TerminalSelector } from "./TerminalSelector";
import { TillChannelPicker } from "./TillChannelPicker";
import { PAYMENT_CHOICES, type PaymentChoice, type PaymentProblem } from "./payments";
import type { CartLine } from "./types";
import type { TillPayment } from "./useTillPayment";

const PROBLEM_KEYS: Record<Exclude<PaymentProblem, null>, string> = {
  split_bad_amount: "Admin.Counter.splitBadAmount",
  split_one_leg: "Admin.Counter.splitOneLeg",
  split_sum: "Admin.Counter.splitSum",
  customer_required: "Admin.Counter.customerRequiredHint",
  terminal_required: "Admin.Counter.terminalRequiredHint",
  plan_required: "Admin.Counter.planRequiredHint",
  installment_ineligible: "Admin.Counter.installmentIneligibleHint",
  quote_loading: "Admin.Counter.quoteLoadingHint",
  quote_error: "Admin.Counter.quoteErrorHint",
};

export const choiceLabelKey = (c: PaymentChoice) => (c === "split" ? "Admin.Counter.paymentSplit" : LEG_LABEL_KEYS[c]);

// Method buttons (cash, card, installment, card to card, debt, split) and what each needs before Complete.
export function TillPaymentSection({
  till,
  total,
  lines = [],
  nets = [],
  overridesLimits,
  disabled,
}: {
  till: TillPayment;
  total: number;
  lines?: CartLine[];
  nets?: number[];
  discount?: number;
  overridesLimits: boolean;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const visibleChoices =
    (till.installmentPlans?.length ?? 0) > 0 || till.choice === "installment"
      ? PAYMENT_CHOICES
      : PAYMENT_CHOICES.filter((c) => c !== "installment");
  const showProblem = till.problem !== null && till.problem !== "customer_required" && till.problem !== "quote_loading";
  return (
    <div className="space-y-2.5">
      <SegmentedControl
        aria-label={t("Admin.Counter.paymentMethod")}
        options={visibleChoices.map((c) => ({ value: c, label: t(choiceLabelKey(c)) }))}
        value={till.choice}
        onValueChange={till.setChoice}
        disabled={disabled}
        columns={3}
      />
      {(till.choice === "card" || till.choice === "installment") && (
        <TillChannelPicker
          mode={till.choice}
          lines={lines}
          nets={nets}
          saleTotal={total}
          terminals={till.terminals}
          plans={till.installmentPlans}
          terminalId={till.terminalId}
          lastTerminalId={till.lastTerminalId}
          onSelectTerminal={till.selectTerminal}
          cardLabel={till.cardLabel}
          onSelectCardLabel={till.setCardLabel}
          installmentChannelId={till.installmentChannelId}
          onSelectPlan={till.setInstallmentChannelId}
          markupAmount={till.markupAmount}
          quotePending={till.quotePending}
          remainderMethod={till.remainderMethod}
          onRemainderMethod={till.setRemainderMethod}
          disabled={disabled}
        />
      )}
      {till.choice === "split" && (
        <div className="space-y-2.5">
          <SplitPaymentEditor total={total} split={till.split} onChange={till.setSplit} disabled={disabled} />
          {till.splitHasCard && (
            <TerminalSelector
              terminals={till.terminals}
              terminalId={till.terminalId}
              lastTerminalId={till.lastTerminalId}
              onSelectTerminal={till.selectTerminal}
              disabled={disabled}
            />
          )}
        </div>
      )}
      {till.needsCustomer && (
        <DebtCustomerBox customer={till.customer} onCustomerChange={till.setCustomer}
          debtAmount={till.debtAmount} overridesLimits={overridesLimits} disabled={disabled} />
      )}
      {showProblem && <p className="text-xs text-destructive">{t(PROBLEM_KEYS[till.problem!])}</p>}
    </div>
  );
}
