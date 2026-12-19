import { useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Money } from "@/components/ui/money";
import { Notice } from "@/components/ui/notice";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { ReturnRefunds } from "./ReturnRefunds";
import {
  RETURN_REASONS, returnBody, returnError,
  type ReturnDraftLine, type ReturnReason, type ReturnRefund, type ReturnSource,
} from "@/lib/returns";
import { StickyActionBar } from "@/components/ui/sticky-action-bar";

interface Preview { refund_total: number; fee_refund?: number; waits_for_owner: boolean; refunds: ReturnRefund[] }

// The lines of one sale or order with how many units come back and why, the order's refund way, the money back
// before saving, and the save itself. One Idempotency-Key per body, so a retry after a lost answer records once.
export function ReturnForm({ source }: { source: ReturnSource }) {
  const { t } = useI18n();
  const [, setLocation] = useLocation();
  const [picked, setPicked] = useState<Record<string, ReturnDraftLine>>({});
  const [method, setMethod] = useState<"cash" | "card_to_card">("cash");
  const [transfer, setTransfer] = useState("");
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Lines where the typed number was above what is left, so the note shows until a valid number is typed.
  const [over, setOver] = useState<Set<string>>(new Set());
  const attempt = useRef<{ body: string; key: string } | null>(null);

  const body = useMemo(() => returnBody(source, picked, { method, transfer, note }), [source, picked, method, transfer, note]);
  const bodyText = JSON.stringify(body);
  const hasTransfer = "transfer_amount" in body;
  const ready = body.lines.length > 0 || hasTransfer;
  const isOrder = source.source === "order";

  const edit = (key: string, patch: Partial<ReturnDraftLine>) => {
    setPreview(null);
    setPicked((p) => ({ ...p, [key]: { ...(p[key] ?? { quantity: 0, reason: "change_of_mind" }), ...patch } }));
  };

  const send = async (path: string, headers?: Record<string, string>) =>
    adminJson<Record<string, unknown>>(apiUrl(path), { method: "POST", body: bodyText, headers });

  const showPreview = async () => {
    setBusy(true);
    setError(null);
    try {
      setPreview((await send("/admin/returns/preview")) as unknown as Preview);
    } catch (e) {
      setError(returnError(e, t));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (attempt.current?.body !== bodyText) attempt.current = { body: bodyText, key: crypto.randomUUID() };
    setBusy(true);
    setError(null);
    try {
      const made = await send("/admin/returns", { "Idempotency-Key": attempt.current.key });
      setLocation(`/admin/returns/${String(made.id)}`);
    } catch (e) {
      setError(returnError(e, t));
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="d-fade rounded-2xl bg-muted p-4 text-sm md:p-5">
        <p className="font-semibold text-ink">
          {isOrder ? t("Admin.Returns.fromOrder").replace("{id}", source.label) : t("Admin.Returns.fromSale").replace("{n}", source.label.slice(1))}
          {source.soldOn && ` · ${source.soldOn}`}
          {source.customer && ` · ${source.customer}`}
        </p>
        {source.returns.length > 0 && (
          <p className="text-muted-foreground">{t("Admin.Returns.earlier").replace("{n}", String(source.returns.length))}</p>
        )}
      </div>

      <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
        {source.lines.map((l) => {
          const line = picked[l.key];
          return (
            <li key={l.key} className="flex flex-wrap items-end gap-3 px-4 py-3.5 md:px-5">
              <div className="min-w-48 flex-1 text-sm">
                <p className="font-medium text-ink">{l.title}{l.isBox && ` · ${t("Admin.Returns.box")}`}</p>
                <p className="text-muted-foreground">
                  {t("Admin.Returns.lineFacts")
                    .replace("{sold}", String(l.quantity)).replace("{back}", String(l.returned)).replace("{left}", String(l.left))}
                  {" · "}{t("Admin.Returns.lineTotal")}: <Money value={l.amount} />
                </p>
              </div>
              {l.left > 0 ? (
                <>
                  <Field label={t("Admin.Returns.quantity")} className="w-24">
                    <Input type="number" inputMode="numeric" min={0} max={l.left} step={1} value={line?.quantity ? String(line.quantity) : ""}
                      aria-describedby={over.has(l.key) ? `ret-max-${l.key}` : undefined}
                      onChange={(e) => {
                        const typed = Math.max(0, Math.trunc(Number(e.target.value) || 0));
                        setOver((prev) => {
                          const next = new Set(prev);
                          if (typed > l.left) next.add(l.key); else next.delete(l.key);
                          return next;
                        });
                        edit(l.key, { quantity: Math.min(l.left, typed) });
                      }} />
                  </Field>
                  {over.has(l.key) && (
                    <p id={`ret-max-${l.key}`} role="status" className="basis-full text-xs text-warning">
                      {t("Admin.Returns.quantityMax").replace("{n}", String(l.left))}
                    </p>
                  )}
                  <Field label={t("Admin.Returns.reason")} className="w-48">
                    <NativeSelect value={line?.reason ?? "change_of_mind"} onChange={(e) => edit(l.key, { reason: e.target.value as ReturnReason })}>
                      {RETURN_REASONS.map((r) => <option key={r} value={r}>{t(`Admin.Returns.reason_${r}`)}</option>)}
                    </NativeSelect>
                  </Field>
                </>
              ) : (
                <span className="text-sm text-muted-foreground">{t("Admin.Returns.nothingLeft")}</span>
              )}
            </li>
          );
        })}
      </ul>

      {isOrder && (
        <div className="space-y-3">
          <SegmentedControl
            aria-label={t("Admin.Returns.orderMethod")}
            value={method}
            onValueChange={(v) => { setPreview(null); setMethod(v); }}
            className="max-w-sm"
            options={[
              { value: "cash", label: t("Admin.Returns.refundCash") },
              { value: "card_to_card", label: t("Admin.Returns.refundCardToCard") },
            ]}
          />
          {source.transferRefundable > 0 && (
            <Field label={t("Admin.Returns.transferBack")} hint={t("Admin.Returns.transferHint").replace("{n}", source.transferRefundable.toFixed(2))} className="max-w-xs">
              <Input type="number" inputMode="decimal" min={0} max={source.transferRefundable} step="0.01" value={transfer}
                onChange={(e) => { setPreview(null); setTransfer(e.target.value); }} />
            </Field>
          )}
        </div>
      )}

      <Field label={t("Admin.Returns.note")}>
        <Textarea value={note} maxLength={500} rows={2} onChange={(e) => { setPreview(null); setNote(e.target.value); }} />
      </Field>

      {error && <Notice tone="danger">{error}</Notice>}
      {preview && (
        <Notice tone={preview.waits_for_owner ? "warning" : "info"} title={<>{t("Admin.Returns.refundTotal")}: <Money value={preview.refund_total} /></>}>
          <ReturnRefunds refunds={preview.refunds} feeRefund={preview.fee_refund ?? 0} />
          {preview.waits_for_owner && <p>{t("Admin.Returns.waitsForOwner")}</p>}
        </Notice>
      )}

      <StickyActionBar inlineFrom="md" className="flex gap-2">
        <Button type="button" variant="outline" size="md" className="flex-1 rounded-[10px] md:flex-none" disabled={!ready || busy} onClick={() => void showPreview()}>{t("Admin.Returns.preview")}</Button>
        <Button type="button" variant="accent" size="md" className="flex-1 rounded-[10px] md:flex-none" disabled={!ready || busy || !preview} onClick={() => void save()}>
          {preview?.waits_for_owner ? t("Admin.Returns.sendForApproval") : t("Admin.Returns.record")}
        </Button>
      </StickyActionBar>
    </div>
  );
}
