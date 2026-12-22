import { useId } from "react";
import { useI18n } from "@/lib/i18n/context";
import { formatDeliveryDay, type DeliveryDays, type DeliveryTimeAnswer } from "@/lib/delivery-time";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { NativeSelect } from "@/components/ui/input";
import { RadioCard } from "./RadioCard";

interface DeliveryTimePickerProps {
  value: DeliveryTimeAnswer;
  onChange: (value: DeliveryTimeAnswer) => void;
  days: DeliveryDays;
  /** "23–24 December": what "as soon as possible" means for the chosen method; "" when it promises no dates. */
  asapWindow: string;
  error?: string;
}

/** #508: when the customer wants the order. The day is a plain list of the days the server allows, so none can be wrong. */
export function DeliveryTimePicker({ value, onChange, days, asapWindow, error }: DeliveryTimePickerProps) {
  const { t, locale } = useI18n();
  const id = useId();
  const dayMissing = value.choice === "date" && !value.date;
  return (
    <fieldset className="space-y-2" aria-describedby={error && !dayMissing ? `${id}-error` : undefined}>
      <legend className="mb-2 text-sm font-medium text-ink">{t("DeliveryTime.whenLegend")}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        <RadioCard name={id} value="asap" checked={value.choice === "asap"} invalid={Boolean(error) && !dayMissing}
          onChange={() => onChange({ ...value, choice: "asap" })} title={t("DeliveryTime.asap")} description={asapWindow} />
        <RadioCard name={id} value="date" index={1} checked={value.choice === "date"} invalid={Boolean(error) && !dayMissing}
          onChange={() => onChange({ ...value, choice: "date" })} title={t("DeliveryTime.pickDay")} />
      </div>
      {value.choice === "date" && days.failed && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-destructive" role="status">{t("DeliveryTime.loadFailed")}</p>
          <Button type="button" variant="outline" onClick={days.reload}>{t("Common.retry")}</Button>
        </div>
      )}
      {value.choice === "date" && !days.failed && (
        <Field id={`${id}-day`} label={t("DeliveryTime.dayLabel")} required error={dayMissing ? error : undefined} className="max-w-md pt-1">
          <NativeSelect value={value.date} disabled={!days.days} onChange={(e) => onChange({ choice: "date", date: e.target.value })}>
            <option value="">{t("Delivery.cityPlaceholder")}</option>
            {days.days?.map((day) => <option key={day} value={day}>{formatDeliveryDay(day, locale)}</option>)}
          </NativeSelect>
        </Field>
      )}
      {error && !dayMissing && <p id={`${id}-error`} className="text-xs text-destructive">{error}</p>}
    </fieldset>
  );
}
