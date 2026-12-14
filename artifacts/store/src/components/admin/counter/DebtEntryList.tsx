import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { apiUrl } from "@/lib/api";
import { adminJson, AdminApiError } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { formatDateTime } from "@/lib/format-date";
import { LEG_LABEL_KEYS } from "./SplitPaymentEditor";
import type { LegMethod } from "./payments";

export interface DebtEntry {
  id: string;
  kind: "repayment" | "write_off" | "reversal" | "return";
  amount: number;
  method: string | null;
  reason: string | null;
  reverses_entry_id: string | null;
  created_at: string;
  actor: { full_name: string | null } | null;
}

const legLabel = (m: string) => LEG_LABEL_KEYS[m as LegMethod] ?? m;
const ENTRY_TITLE: Record<DebtEntry["kind"], string> = {
  repayment: "Admin.Counter.repaymentTitle",
  write_off: "Admin.Counter.writeOffTitle",
  reversal: "Admin.Counter.reversalTitle",
  return: "Admin.Returns.debtEntryTitle", // S11: a return lowered the debt; undone only by its own rules
};

// A customer's repayments, write-offs and reversals (S6 AC 15, audit M1). The owner can undo a repayment or write-off
// typed by mistake, once, with a reason: a reversal row puts the amount back on the balance.
export function DebtEntryList({ entries, isOwner, onDone }: { entries: DebtEntry[]; isOwner: boolean; onDone: () => void }) {
  const { t } = useI18n();
  const [target, setTarget] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const reversed = new Set(entries.map((e) => e.reverses_entry_id).filter((x): x is string => x !== null));

  const reverse = async (id: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await adminJson(apiUrl(`/admin/counter/debt-entries/${id}/reverse`), { method: "POST", body: JSON.stringify({ reason: reason.trim() }) });
      setTarget(null);
      setReason("");
      onDone();
    } catch (e) {
      setMessage(t(e instanceof AdminApiError && e.code === "ST092" ? "Admin.Counter.reversalNotAllowed" : "Admin.Common.error"));
    } finally {
      setBusy(false);
    }
  };

  if (entries.length === 0) return <p className="rounded-lg border border-border p-3 text-sm text-muted-foreground">{t("Admin.Common.noResults")}</p>;
  return (
    <ul className="divide-y divide-border rounded-lg border border-border text-sm">
      {entries.map((e) => (
        <li key={e.id} className="space-y-2 p-3">
          <div className="flex flex-wrap justify-between gap-2">
            <span>
              {t(ENTRY_TITLE[e.kind])}
              {e.kind === "repayment" ? ` · ${t(legLabel(e.method ?? ""))}` : ` · ${e.reason ?? ""}`}
              {reversed.has(e.id) && ` · ${t("Admin.Counter.entryReversed")}`}
            </span>
            <span className="tabular-nums">{e.kind === "reversal" ? "+" : "−"}{Number(e.amount).toFixed(2)} AZN</span>
            <span className="text-muted-foreground">{formatDateTime(e.created_at)} · {e.actor?.full_name ?? ""}</span>
            {isOwner && e.kind !== "reversal" && e.kind !== "return" && !reversed.has(e.id) && target !== e.id && (
              <button type="button" className="text-destructive underline" disabled={busy} onClick={() => { setTarget(e.id); setReason(""); }}>
                {t("Admin.Counter.reversalAction")}
              </button>
            )}
          </div>
          {target === e.id && (
            <fieldset className="flex flex-wrap items-end gap-2" disabled={busy}>
              <legend className="sr-only">{t("Admin.Counter.reversalAction")}</legend>
              <Field label={t("Admin.Counter.reversalReason")}>
                <Input value={reason} maxLength={500} onChange={(ev) => setReason(ev.target.value)} />
              </Field>
              <Button type="button" variant="destructive" size="sm" disabled={!reason.trim()} onClick={() => void reverse(e.id)}>
                {t("Admin.Counter.reversalSave")}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setTarget(null)}>{t("Admin.Counter.cancel")}</Button>
            </fieldset>
          )}
        </li>
      ))}
      {message && <li role="status" className="p-3 text-destructive">{message}</li>}
    </ul>
  );
}
