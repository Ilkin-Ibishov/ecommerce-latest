import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { formatDate } from "@/lib/format-date";
import { formatAzn } from "@/lib/format-money";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Money } from "@/components/ui/money";
import { Notice } from "@/components/ui/notice";
import type { OrderTransferRow } from "@/lib/queries/order-desk";
import type { DeskResult } from "./useOrderDesk";
import { VoidTransferDialog } from "./VoidTransferDialog";

const OPEN = ["pending", "phone_verified", "preparing", "ready_for_dispatch", "shipped", "delivery_failed"];

/** "1,50" or "1.50" to 1.5; anything else (or more than 2 decimals) to null. */
export function parseAzn(raw: string): number | null {
  const s = raw.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n : null;
}

/** S9: transfers ("paid by transfer") on an order; only the owner voids one, with a reason. */
export function OrderTransfersPanel({
  status, transfers, canRecord, canVoid, recordTransfer, voidTransfer,
}: {
  status: string;
  transfers: OrderTransferRow[];
  /** #541: POST /admin/orders/:id/transfers needs orders.manage. */
  canRecord: boolean;
  /** POST …/transfers/:transferId/void needs money.out. */
  canVoid: boolean;
  recordTransfer: (amount: number, note: string) => Promise<DeskResult>;
  voidTransfer: (id: string, reason: string) => Promise<DeskResult>;
}) {
  const { t } = useI18n();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DeskResult | null>(null);
  const [voiding, setVoiding] = useState<OrderTransferRow | null>(null);
  const parsed = parseAzn(amount);
  const amountError = amount.trim() !== "" && parsed === null ? t("Admin.OrderDesk.err_invalid_input") : undefined;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || parsed === null) return;
    setBusy(true);
    setResult(null);
    const r = await recordTransfer(parsed, note);
    setResult(r);
    if (r.ok) {
      setAmount("");
      setNote("");
    }
    setBusy(false);
  };

  return (
    <section aria-labelledby="order-transfers" className="space-y-3 rounded-2xl border border-border bg-card p-4 md:p-6 no-print">
      <h2 id="order-transfers" className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.OrderDesk.transfersTitle")}</h2>
      {transfers.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("Admin.OrderDesk.noTransfers")}</p>
      ) : (
        <ul className="divide-y divide-border text-sm">
          {transfers.map((tr) => (
            <li key={tr.id} className="flex flex-wrap items-center gap-x-3 py-2">
              <Money value={tr.amount} className={tr.voided_at ? "line-through text-muted-foreground" : "font-medium"} />
              <span className="text-muted-foreground">{formatDate(tr.created_at)}</span>
              {canVoid && !tr.voided_at && (
                <button
                  type="button"
                  onClick={() => setVoiding(tr)}
                  className="ml-auto rounded-lg border border-border px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted"
                >
                  {t("Admin.OrderDesk.void")}
                </button>
              )}
              {tr.note && <span className="basis-full text-muted-foreground">{tr.note}</span>}
              {tr.voided_at && (
                <span className="basis-full text-xs text-destructive">
                  {t("Admin.OrderDesk.voidedReason").replace("{reason}", tr.void_reason ?? "")}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {OPEN.includes(status) && canRecord && (
        <form onSubmit={submit} noValidate className="space-y-3 border-t border-border pt-3">
          <Field label={t("Admin.OrderDesk.amount")} error={amountError} required>
            <Input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="max-w-40"
            />
          </Field>
          <Field label={t("Admin.OrderDesk.notes")}>
            <Textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {result && <Notice tone={result.ok ? "success" : "danger"}>{result.message}</Notice>}
          <Button type="submit" variant="secondary" disabled={busy || parsed === null}>
            {busy ? t("Admin.OrderDesk.saving") : t("Admin.OrderDesk.recordTransfer")}
          </Button>
        </form>
      )}
      <VoidTransferDialog
        transfer={voiding}
        amountText={voiding ? formatAzn(voiding.amount) : ""}
        onClose={() => setVoiding(null)}
        onVoid={async (reason) => {
          const r = voiding ? await voidTransfer(voiding.id, reason) : null;
          if (r?.ok) {
            setVoiding(null);
            setResult(r);
          }
          return r;
        }}
      />
    </section>
  );
}
