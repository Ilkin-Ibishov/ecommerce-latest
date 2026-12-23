import { useI18n } from "@/lib/i18n/context";
import { bakuNow, EMPTY_DELIVERY_WINDOW, type DeliveryWindowInput } from "@/lib/delivery-time";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

interface DeliveryWindowFieldsProps {
  value: DeliveryWindowInput;
  onChange: (next: DeliveryWindowInput) => void;
  disabled?: boolean;
  required?: boolean;
  showHint?: boolean;
  allowClear?: boolean;
}

/** #614: shared day + optional from/to time fields (Asia/Baku) with visible labels. */
export function DeliveryWindowFields({
  value,
  onChange,
  disabled,
  required,
  showHint = true,
  allowClear = false,
}: DeliveryWindowFieldsProps) {
  const { t } = useI18n();
  const minDay = bakuNow().day;
  const hasAny = Boolean(value.date || value.start || value.end);
  return (
    <div className="space-y-2">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("DeliveryTime.dayLabel")} required={required}>
          <Input
            type="date"
            min={minDay}
            value={value.date}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, date: e.target.value })}
          />
        </Field>
        <Field label={t("DeliveryTime.agreedWindowFrom")}>
          <Input
            type="time"
            value={value.start}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, start: e.target.value })}
          />
        </Field>
        <Field label={t("DeliveryTime.agreedWindowTo")}>
          <Input
            type="time"
            value={value.end}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, end: e.target.value })}
          />
        </Field>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {showHint && <p className="text-xs text-muted-foreground">{t("DeliveryTime.agreedWindowHint")}</p>}
        {allowClear && hasAny && (
          <Button
            type="button"
            variant="ghost"
            disabled={disabled}
            onClick={() => onChange({ ...EMPTY_DELIVERY_WINDOW })}
          >
            {t("DeliveryTime.agreedWindowClear")}
          </Button>
        )}
      </div>
    </div>
  );
}
