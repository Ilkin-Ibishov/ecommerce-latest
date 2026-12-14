import { SegmentedControl } from "@/components/ui/segmented-control";
import { useI18n } from "@/lib/i18n/context";

export type DepositMethod = "cash" | "card" | "card_to_card";

// How a deposit was paid (S7 AC 12): only cash goes into the cash box, and only cash can be handed back from it.
export function DepositMethodPicker({ value, onChange, disabled = false }: {
  value: DepositMethod;
  onChange: (m: DepositMethod) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-1">
      <span className="block font-semibold text-ink">{t("Admin.Cash.paymentMethod")}</span>
      <SegmentedControl aria-label={t("Admin.Cash.paymentMethod")} value={value} onValueChange={onChange} disabled={disabled}
        options={[
          { value: "cash", label: t("Admin.Counter.paymentCash") },
          { value: "card", label: t("Admin.Counter.paymentCard") },
          { value: "card_to_card", label: t("Admin.Counter.paymentCardToCard") },
        ]} />
    </div>
  );
}
