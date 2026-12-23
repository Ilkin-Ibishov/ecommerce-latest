import { useId } from "react";
import { useI18n } from "@/lib/i18n/context";
import { RadioCard } from "./RadioCard";

export type DeliveryWay = "pickup" | "delivery";

/** The question and its two answers; checkout asks the customer, the phone-order form speaks to staff. */
export interface DeliveryKindLabels {
  legend: string;
  pickup: string;
  delivery: string;
}

interface DeliveryKindPickerProps {
  value: DeliveryWay | "";
  onChange: (way: DeliveryWay) => void;
  error?: string;
  labels?: DeliveryKindLabels;
}

/** #508: the first question of the delivery section. Shown only when the store offers both. */
export function DeliveryKindPicker({ value, onChange, error, labels }: DeliveryKindPickerProps) {
  const { t } = useI18n();
  const id = useId();
  const text = labels ?? { legend: t("DeliveryTime.howLegend"), pickup: t("DeliveryTime.pickup"), delivery: t("DeliveryTime.delivery") };
  return (
    <fieldset className="space-y-2" aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="mb-2 text-sm font-medium text-ink">{text.legend}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        <RadioCard name={id} value="pickup" checked={value === "pickup"} onChange={() => onChange("pickup")} invalid={Boolean(error)} title={text.pickup} />
        <RadioCard name={id} value="delivery" checked={value === "delivery"} onChange={() => onChange("delivery")} index={1} invalid={Boolean(error)} title={text.delivery} />
      </div>
      {error && <p id={`${id}-error`} className="text-xs text-destructive">{error}</p>}
    </fieldset>
  );
}
