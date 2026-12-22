import { useId } from "react";
import { useI18n } from "@/lib/i18n/context";
import { RadioCard } from "./RadioCard";

export type DeliveryWay = "pickup" | "delivery";

/** #508: the first question of the delivery section. Shown only when the store offers both. */
export function DeliveryKindPicker({ value, onChange, error }: { value: DeliveryWay | ""; onChange: (way: DeliveryWay) => void; error?: string }) {
  const { t } = useI18n();
  const id = useId();
  return (
    <fieldset className="space-y-2" aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="mb-2 text-sm font-medium text-ink">{t("DeliveryTime.howLegend")}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        <RadioCard name={id} value="pickup" checked={value === "pickup"} onChange={() => onChange("pickup")} invalid={Boolean(error)} title={t("DeliveryTime.pickup")} />
        <RadioCard name={id} value="delivery" checked={value === "delivery"} onChange={() => onChange("delivery")} index={1} invalid={Boolean(error)} title={t("DeliveryTime.delivery")} />
      </div>
      {error && <p id={`${id}-error`} className="text-xs text-destructive">{error}</p>}
    </fieldset>
  );
}
