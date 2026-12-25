import { useI18n } from "@/lib/i18n/context";
import { bakuNow, EMPTY_DELIVERY_WINDOW, slotsOfDay, useDeliveryDays, type DeliveryWindowInput } from "@/lib/delivery-time";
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
  /** #617: the order's delivery method; its store windows for the chosen day show as quick picks. */
  methodId?: string | null;
  /** #508: the day is already chosen elsewhere (the phone order's time answer): only the hours are asked. */
  fixedDay?: boolean;
  /** Replaces the default hint under the fields. */
  hint?: string;
}

/**
 * #614: shared day + optional from/to time fields (Asia/Baku) with visible labels. #617: with a method, the store's
 * windows of the chosen day (as checkout offers them) fill the hours in one tap; a full one is shown but not offered.
 * Staff may still type other hours.
 */
export function DeliveryWindowFields({
  value,
  onChange,
  disabled,
  required,
  showHint = true,
  allowClear = false,
  methodId,
  fixedDay = false,
  hint,
}: DeliveryWindowFieldsProps) {
  const { t } = useI18n();
  // With a fixed day the time answer above already lists the store's windows, so none are offered twice.
  const days = useDeliveryDays(fixedDay ? "" : methodId ?? "");
  const slots = value.date ? slotsOfDay(days, value.date) : null;
  const minDay = bakuNow().day;
  const hasAny = Boolean((!fixedDay && value.date) || value.start || value.end);
  return (
    <div className="space-y-2">
      <div className={fixedDay ? "grid gap-3 sm:grid-cols-2" : "grid gap-3 sm:grid-cols-3"}>
        {!fixedDay && (
          <Field label={t("DeliveryTime.dayLabel")} required={required}>
            <Input
              type="date"
              min={minDay}
              value={value.date}
              disabled={disabled}
              onChange={(e) => onChange({ ...value, date: e.target.value })}
            />
          </Field>
        )}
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
      {slots && slots.length > 0 && (
        <div className="space-y-1" data-testid="store-slot-picks">
          <p className="text-xs font-medium text-ink">{t("DeliveryTime.storeSlots")}</p>
          <div className="flex flex-wrap gap-2">
            {slots.map((s) => (
              <Button key={s.id} type="button" size="sm" disabled={disabled || s.full}
                variant={value.start === s.start && value.end === s.end ? "default" : "outline"}
                onClick={() => onChange({ ...value, start: s.start, end: s.end })}>
                <span className="tabular-nums">{s.start}–{s.end}</span>
                {s.full && <span className="ml-1 text-xs">· {t("DeliveryTime.slotFull")}</span>}
              </Button>
            ))}
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {showHint && <p className="text-xs text-muted-foreground">{hint ?? t("DeliveryTime.agreedWindowHint")}</p>}
        {allowClear && hasAny && (
          <Button
            type="button"
            variant="ghost"
            disabled={disabled}
            onClick={() => onChange(fixedDay ? { ...value, start: "", end: "" } : { ...EMPTY_DELIVERY_WINDOW })}
          >
            {t("DeliveryTime.agreedWindowClear")}
          </Button>
        )}
      </div>
    </div>
  );
}
