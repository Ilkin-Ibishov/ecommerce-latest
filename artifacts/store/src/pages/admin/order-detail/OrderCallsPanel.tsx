import { useId, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { formatDateTime } from "@/lib/format-date";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { OrderCallRow } from "@/lib/queries/order-desk";
import type { DeskResult } from "./useOrderDesk";

const FINISHED = ["delivered", "refused_at_delivery", "cancelled"];
type Outcome = "answered" | "no_answer";

/** S9: the call log of an order, and the form to log one (an answered call can confirm a waiting order). */
export function OrderCallsPanel({
  status, calls, canLog, logCall,
}: {
  status: string;
  /** #541: POST /admin/orders/:id/calls needs orders.manage. */
  canLog: boolean;
  calls: OrderCallRow[];
  logCall: (outcome: Outcome, note: string, confirm: boolean) => Promise<DeskResult>;
}) {
  const { t } = useI18n();
  const confirmId = useId();
  const [outcome, setOutcome] = useState<Outcome>("answered");
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DeskResult | null>(null);
  const canConfirm = status === "pending" && outcome === "answered";
  const open = !FINISHED.includes(status);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setResult(null);
    const r = await logCall(outcome, note, canConfirm && confirm);
    setResult(r);
    if (r.ok) {
      setNote("");
      setConfirm(false);
    }
    setBusy(false);
  };

  return (
    <section aria-labelledby="order-calls" className="space-y-3 rounded-2xl border border-border bg-card p-4 md:p-6 no-print">
      <h2 id="order-calls" className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.OrderDesk.callsTitle")}</h2>
      {calls.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("Admin.OrderDesk.noCalls")}</p>
      ) : (
        <ul className="divide-y divide-border text-sm">
          {calls.map((c) => (
            <li key={c.id} className="flex flex-wrap gap-x-3 py-2">
              <span className={c.outcome === "answered" ? "font-medium" : "font-medium text-amber-700 dark:text-amber-400"}>
                {c.outcome === "answered" ? t("Admin.OrderDesk.outcomeAnswered") : t("Admin.OrderDesk.outcomeNoAnswer")}
              </span>
              <span className="tabular text-muted-foreground">{formatDateTime(c.created_at)}</span>
              {c.note && <span className="basis-full text-muted-foreground">{c.note}</span>}
            </li>
          ))}
        </ul>
      )}
      {open && canLog && (
        <form onSubmit={submit} className="space-y-3 border-t border-border pt-3">
          <div className="space-y-1">
            <p aria-hidden="true" className="text-sm font-medium">{t("Admin.OrderDesk.outcome")}</p>
            <SegmentedControl<Outcome>
              aria-label={t("Admin.OrderDesk.outcome")}
              options={[
                { value: "answered", label: t("Admin.OrderDesk.outcomeAnswered") },
                { value: "no_answer", label: t("Admin.OrderDesk.outcomeNoAnswer") },
              ]}
              value={outcome}
              onValueChange={setOutcome}
            />
          </div>
          <Field label={t("Admin.OrderDesk.notes")}>
            <Textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {canConfirm && (
            <div className="flex items-center gap-2">
              <input
                id={confirmId}
                type="checkbox"
                checked={confirm}
                onChange={(e) => setConfirm(e.target.checked)}
                className="h-4 w-4 rounded border-border"
              />
              <label htmlFor={confirmId} className="text-sm">{t("Admin.OrderDesk.confirmOrder")}</label>
            </div>
          )}
          {result && <Notice tone={result.ok ? "success" : "danger"}>{result.message}</Notice>}
          <Button type="submit" variant="secondary" disabled={busy}>
            {busy ? t("Admin.OrderDesk.saving") : t("Admin.OrderDesk.logCall")}
          </Button>
        </form>
      )}
    </section>
  );
}
