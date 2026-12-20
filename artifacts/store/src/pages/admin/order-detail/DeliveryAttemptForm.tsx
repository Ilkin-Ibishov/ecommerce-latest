import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ATTEMPT_REASONS, nextDateBounds, type AttemptBody, type AttemptReason } from "./attempt-dates";

/**
 * #496 (FR-05): why a delivery failed, a note ("other" needs one) and, if the customer said, the next day. Used on the
 * order page and on the courier's screen; the database checks the same rules.
 */
export function DeliveryAttemptForm({ idPrefix, busy, onSubmit, onClose }: {
  idPrefix: string;
  busy: boolean;
  onSubmit: (body: AttemptBody) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [reason, setReason] = useState<AttemptReason | "">("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState("");
  const { min, max } = nextDateBounds();
  const noteMissing = reason === "other" && note.trim() === "";
  const dateBad = date !== "" && (date < min || date > max);
  const ready = reason !== "" && !noteMissing && !dateBad;

  return (
    <form
      className="space-y-3 rounded-[10px] border border-border p-3 no-print"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready || reason === "") return;
        onSubmit({
          reason,
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(date ? { next_delivery_date: date } : {}),
        });
      }}
    >
      <Field label={t("Admin.Delivery.attemptReason")} required>
        <NativeSelect id={`${idPrefix}-reason`} value={reason} disabled={busy}
          onChange={(e) => setReason(e.target.value as AttemptReason | "")}>
          <option value="">—</option>
          {ATTEMPT_REASONS.map((r) => <option key={r} value={r}>{t(`Admin.Delivery.reason_${r}`)}</option>)}
        </NativeSelect>
      </Field>
      <Field label={t("Admin.Delivery.attemptNote")} hint={t("Admin.Delivery.attemptNoteHint")} required={reason === "other"}>
        <Textarea id={`${idPrefix}-note`} rows={2} maxLength={500} value={note} disabled={busy} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Field label={t("Admin.Delivery.attemptNextDate")} hint={t("Admin.Delivery.attemptNextDateHint")}
        error={dateBad ? t("Admin.Delivery.err_next_date_out_of_range") : undefined}>
        <Input id={`${idPrefix}-date`} type="date" min={min} max={max} value={date} disabled={busy} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !ready}>{t("Admin.Delivery.attemptSubmit")}</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("Admin.Delivery.attemptClose")}</Button>
      </div>
    </form>
  );
}
