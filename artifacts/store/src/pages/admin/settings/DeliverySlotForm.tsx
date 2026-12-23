import { useId, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export interface SlotDraft {
  start: string;
  end: string;
  /** "" means no limit. */
  capacity: string;
}

export const EMPTY_SLOT: SlotDraft = { start: "", end: "", capacity: "" };

const CLOCK = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const LIMIT = /^[1-9][0-9]{0,2}$/;

/** The request body, or the message key of the first field that is wrong. */
export function slotBody(d: SlotDraft): { body?: { start: string; end: string; capacity: number | null }; error?: string } {
  if (!CLOCK.test(d.start) || !CLOCK.test(d.end) || d.end <= d.start) return { error: "Admin.DeliverySlots.hoursInvalid" };
  if (d.capacity.trim() !== "" && !LIMIT.test(d.capacity.trim())) return { error: "Admin.DeliverySlots.limitInvalid" };
  return { body: { start: d.start, end: d.end, capacity: d.capacity.trim() === "" ? null : Number(d.capacity.trim()) } };
}

/** #617: one window's hours and its optional order limit. */
export function DeliverySlotForm({ initial, busy, onSave, onCancel }: {
  initial: SlotDraft;
  busy: boolean;
  onSave: (d: SlotDraft) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [d, setD] = useState(initial);
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); onSave(d); }}>
      <Field id={`${id}-start`} label={t("Admin.DeliverySlots.start")} className="w-32">
        <Input type="time" value={d.start} disabled={busy} onChange={(e) => setD({ ...d, start: e.target.value })} />
      </Field>
      <Field id={`${id}-end`} label={t("Admin.DeliverySlots.end")} className="w-32">
        <Input type="time" value={d.end} disabled={busy} onChange={(e) => setD({ ...d, end: e.target.value })} />
      </Field>
      <Field id={`${id}-limit`} label={t("Admin.DeliverySlots.limit")} hint={t("Admin.DeliverySlots.limitHint")} className="w-40">
        <Input value={d.capacity} inputMode="numeric" maxLength={3} disabled={busy} onChange={(e) => setD({ ...d, capacity: e.target.value })} />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>{t("Admin.DeliverySlots.save")}</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{t("Admin.DeliverySlots.cancel")}</Button>
      </div>
    </form>
  );
}
