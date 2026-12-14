import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { useI18n } from "@/lib/i18n/context";
import { toCents } from "../counter/payments";
import { cashPost, type CashCount, type CashPerson } from "./cash-api";
import { useCashAction, type CashMessage } from "./use-cash-action";

interface CloseResult { needs_owner: boolean }

// Closing the box (S7 AC 5-8): what stays in the box, who took the rest, and why the count differs.
// A seller's difference over 5 AZN waits for the owner; the database decides that, not this screen.
export function CashCloseSection({ periodId, last, countsInPeriod, people, onClosed }: {
  periodId: string;
  last: CashCount;
  countsInPeriod: number;
  people: CashPerson[];
  /** The page shows the outcome: this section is gone once the period is closed. */
  onClosed: (outcome: CashMessage) => void;
}) {
  const { t } = useI18n();
  const [kept, setKept] = useState(last.counted_amount.toFixed(2));
  const [takenBy, setTakenBy] = useState("");
  const [reason, setReason] = useState("");
  const { busy, message, run } = useCashAction();
  const keptCents = toCents(kept);
  const keptBad = keptCents === null || keptCents > Math.round(last.counted_amount * 100);
  const takesRest = !keptBad && keptCents < Math.round(last.counted_amount * 100);
  const differs = last.difference !== 0;
  const blocked = (differs && countsInPeriod < 2) || keptBad || (takesRest && !takenBy) || (differs && !reason.trim());
  const close = () => run(() => cashPost<CloseResult>("/admin/cash/closes", {
    period_close_id: periodId,
    kept_amount: (keptCents ?? 0) / 100,
    ...(takesRest ? { taken_by: takenBy } : {}),
    ...(reason.trim() ? { reason: reason.trim() } : {}),
  }), (r) => {
    onClosed(r.needs_owner
      ? { tone: "warning", text: t("Admin.Cash.closedWaits") }
      : { tone: "success", text: t("Admin.Cash.closed") });
    return null;
  });
  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-4 md:p-6">
      <h2 className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Cash.closeTitle")}</h2>
      <Field label={t("Admin.Cash.keptLabel")} hint={t("Admin.Cash.keptHint")} error={keptBad ? t("Admin.Cash.errKept") : undefined}>
        <Input type="text" inputMode="decimal" autoComplete="off" value={kept} onChange={(e) => setKept(e.target.value)} />
      </Field>
      {takesRest && (
        <Field label={t("Admin.Cash.takenByLabel")}>
          <NativeSelect value={takenBy} onChange={(e) => setTakenBy(e.target.value)}>
            <option value="">{t("Admin.Cash.choosePerson")}</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.full_name ?? p.id}</option>)}
          </NativeSelect>
        </Field>
      )}
      {differs && (
        <Field label={t("Admin.Cash.reasonLabel")}>
          <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      )}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Button type="button" variant="accent" size="md" className="w-full rounded-[10px] sm:w-auto" onClick={close} disabled={busy || blocked}>{t("Admin.Cash.closeButton")}</Button>
    </section>
  );
}
