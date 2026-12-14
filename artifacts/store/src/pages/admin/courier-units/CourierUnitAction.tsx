import { useState, type FormEvent } from "react";
import { useI18n } from "@/lib/i18n/context";

export type CourierStep = "receive" | "not-returned" | "waive";

const STEP_LABEL: Record<CourierStep, string> = {
  receive: "Admin.CourierUnits.receive",
  "not-returned": "Admin.CourierUnits.notReturned",
  waive: "Admin.CourierUnits.waive",
};

/** One step on one line: a quantity (receive, not returned) or a note (waive). */
export function CourierUnitAction({
  step, itemId, outstanding, busy, onSubmit, onCancel,
}: {
  step: CourierStep;
  itemId: string;
  outstanding: number;
  busy: boolean;
  onSubmit: (body: { item_id: string; quantity: number } | { item_id: string; note: string }) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState(step === "waive" ? "" : String(outstanding));
  const inputId = `courier-${step}-${itemId}`;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (step === "waive") onSubmit({ item_id: itemId, note: value.trim() });
    else onSubmit({ item_id: itemId, quantity: Number(value) });
  };

  return (
    <form onSubmit={submit} className="flex items-center gap-2 flex-wrap">
      <label htmlFor={inputId} className="text-xs text-muted-foreground">
        {step === "waive" ? t("Admin.CourierUnits.waiveNoteLabel") : t("Admin.CourierUnits.quantityLabel")}
      </label>
      {step === "waive" ? (
        <input
          id={inputId}
          type="text"
          required
          maxLength={500}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={t("Admin.CourierUnits.waiveNotePlaceholder")}
          className="h-11 w-full rounded-[10px] border border-input bg-background px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring user-invalid:border-destructive sm:w-56 md:h-9"
        />
      ) : (
        <input
          id={inputId}
          type="number"
          inputMode="numeric"
          required
          min={1}
          max={outstanding}
          step={1}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="tabular h-11 w-20 rounded-[10px] border border-input bg-background px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring user-invalid:border-destructive md:h-9"
        />
      )}
      <button type="submit" disabled={busy} className="d-press inline-flex min-h-11 items-center rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50 md:min-h-9">
        {t(STEP_LABEL[step])}
      </button>
      <button type="button" onClick={onCancel} disabled={busy} className="d-press inline-flex min-h-11 items-center rounded-[10px] border border-input px-3 text-sm text-ink hover:bg-muted md:min-h-9">
        {t("Admin.CourierUnits.cancel")}
      </button>
    </form>
  );
}
