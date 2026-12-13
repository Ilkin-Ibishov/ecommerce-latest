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
          className="px-2 py-1 rounded-md border border-border bg-background text-sm w-56 user-invalid:border-destructive"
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
          className="px-2 py-1 rounded-md border border-border bg-background text-sm w-20 user-invalid:border-destructive"
        />
      )}
      <button type="submit" disabled={busy} className="px-3 py-1 rounded-md bg-primary text-primary-foreground text-xs font-medium disabled:opacity-50">
        {t(STEP_LABEL[step])}
      </button>
      <button type="button" onClick={onCancel} disabled={busy} className="px-3 py-1 rounded-md border border-border text-xs">
        {t("Admin.CourierUnits.cancel")}
      </button>
    </form>
  );
}
