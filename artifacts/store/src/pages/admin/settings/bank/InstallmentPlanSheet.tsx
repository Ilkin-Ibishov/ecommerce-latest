import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/lib/i18n/context";
import {
  createPaymentChannels, parseDecimal2, parseWholeInt, paymentChannelErrorKey,
  updatePaymentChannel, validateInstallmentRows, type InstallmentTermDraft, type PaymentChannel,
} from "./bank-channels-api";
import { InstallmentTermRows } from "./InstallmentTermRows";

interface Props {
  open: boolean;
  editing: PaymentChannel | null;
  terminals: PaymentChannel[];
  defaultTerminalId: string | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

let nextRowKey = 1;
const makeRow = (termMonths = ""): InstallmentTermDraft => ({
  key: String(nextRowKey++), term_months: termMonths, pct: "", fixed_fee: "0", markup_pct: "0",
});

// U1 multi-term installment plan form (create) + single-plan editor (edit).
export function InstallmentPlanSheet({ open, editing, terminals, defaultTerminalId, onClose, onSaved }: Props) {
  const { t } = useI18n();
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const labelRef = useRef<HTMLInputElement>(null);
  const bankRef = useRef<HTMLInputElement>(null);
  const markupRef = useRef<HTMLInputElement>(null);

  const activeTerminals = terminals.filter((c) => c.active);
  const [posId, setPosId] = useState("");
  const [label, setLabel] = useState("");
  const [bankName, setBankName] = useState("");
  const [bankTouched, setBankTouched] = useState(false);
  const [rows, setRows] = useState<InstallmentTermDraft[]>([]);
  const [editMarkup, setEditMarkup] = useState("0");
  const [active, setActive] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSubmitted(false);
    setServerError(null);
    if (editing) {
      setPosId(editing.pos_channel_id ?? "");
      setLabel(editing.label);
      setBankName(editing.bank_name);
      setBankTouched(true);
      setEditMarkup(String(editing.markup_pct ?? 0));
      setActive(editing.active);
      setRows([]);
      return;
    }
    const chosen = activeTerminals.find((c) => c.id === defaultTerminalId) ?? activeTerminals[0];
    setPosId(chosen?.id ?? "");
    setLabel("");
    setBankName(chosen?.bank_name ?? "");
    setBankTouched(false);
    setRows([makeRow("3")]);
    setActive(true);
  }, [open, editing, defaultTerminalId]);

  const linkedTerminal = terminals.find((c) => c.id === (editing?.pos_channel_id ?? posId)) ?? null;
  const labelBad = label.trim() === "";
  const bankBad = bankName.trim() === "";
  const rowErrors = editing ? {} : validateInstallmentRows(rows);
  const editMarkupVal = parseDecimal2(editMarkup);
  const editMarkupBad = Boolean(editing && (editMarkupVal === null || editMarkupVal < 0 || editMarkupVal > 50));
  const hasPositiveMarkup = editing ? (editMarkupVal ?? 0) > 0 : rows.some((r) => (parseDecimal2(r.markup_pct) ?? 0) > 0);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setServerError(null);
    if (labelBad) { labelRef.current?.focus(); return; }
    if (bankBad) { bankRef.current?.focus(); return; }
    if (editing) {
      if (editMarkupBad) { markupRef.current?.focus(); return; }
      setBusy(true);
      try {
        await updatePaymentChannel(editing.id, { label: label.trim(), bank_name: bankName.trim(), markup_pct: editMarkupVal ?? 0, active });
        onSaved(t("Admin.Money.channelUpdated"));
        onClose();
      } catch (err) { setServerError(t(paymentChannelErrorKey(err))); } finally { setBusy(false); }
      return;
    }
    if (!posId || Object.keys(rowErrors).length > 0 || rows.length === 0) {
      requestAnimationFrame(() => { formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); });
      return;
    }
    setBusy(true);
    try {
      const plans = rows.map((r) => {
        const parsedPct = r.pct.trim() === "" ? null : parseDecimal2(r.pct);
        return {
          term_months: parseWholeInt(r.term_months)!,
          pct: parsedPct,
          fixed_fee: parsedPct === null ? 0 : (parseDecimal2(r.fixed_fee) ?? 0),
          markup_pct: parseDecimal2(r.markup_pct) ?? 0,
        };
      });
      await createPaymentChannels({ kind: "installment", pos_channel_id: posId, label: label.trim(), bank_name: bankName.trim(), active, plans });
      onSaved(t("Admin.Money.plansCreated").replace("{count}", String(plans.length)));
      onClose();
    } catch (err) { setServerError(t(paymentChannelErrorKey(err))); } finally { setBusy(false); }
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title={t(editing ? "Admin.Money.editInstallment" : "Admin.Money.addInstallment")}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy} className="min-h-11">{t("Admin.Common.cancel")}</Button>
          <Button type="submit" form={formId} disabled={busy || (!editing && activeTerminals.length === 0)} className="min-h-11">
            {editing ? t("Admin.Common.save") : t("Admin.Money.savePlansCount").replace("{count}", String(rows.length))}
          </Button>
        </div>
      }
    >
      <form ref={formRef} id={formId} onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
        {editing ? (
          <p className="text-sm text-muted-foreground">
            {t("Admin.Money.linkedTerminalLabel")}:{" "}
            <strong className="font-medium text-ink">{linkedTerminal ? `${linkedTerminal.bank_name} · ${linkedTerminal.label}` : "—"}</strong>{" "}
            · {editing.term_months} {t("Admin.Money.monthsShort")}
          </p>
        ) : (
          <Field label={t("Admin.Money.linkedTerminalLabel")} required>
            <NativeSelect
              name="pos_channel_id" value={posId}
              onChange={(e) => {
                const id = e.target.value;
                setPosId(id);
                const nextTerm = activeTerminals.find((c) => c.id === id);
                if (nextTerm && !bankTouched) setBankName(nextTerm.bank_name);
              }}
            >
              {activeTerminals.map((term) => (
                <option key={term.id} value={term.id}>
                  {term.bank_name === term.label ? term.bank_name : `${term.bank_name} · ${term.label}`}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Admin.Money.planCardNameLabel")} error={submitted && labelBad ? t("Admin.Money.errRequired") : undefined} required>
            <Input ref={labelRef} name="label" maxLength={80} autoComplete="off" placeholder={t("Admin.Money.planCardNamePlaceholder")} value={label} onChange={(e) => { setLabel(e.target.value); setServerError(null); }} />
          </Field>
          <Field label={t("Admin.Money.terminalBankLabel")} error={submitted && bankBad ? t("Admin.Money.errRequired") : undefined} required>
            <Input ref={bankRef} name="bank_name" maxLength={80} autoComplete="off" placeholder={t("Admin.Money.terminalBankPlaceholder")} value={bankName} onChange={(e) => { setBankTouched(true); setBankName(e.target.value); setServerError(null); }} />
          </Field>
        </div>
        {editing ? (
          <Field label={t("Admin.Money.markupLabel")} hint={t("Admin.Money.markupHint")} error={submitted && editMarkupBad ? t("Admin.Money.errMarkup") : undefined}>
            <Input ref={markupRef} name="markup_pct" type="text" inputMode="decimal" autoComplete="off" value={editMarkup} onChange={(e) => { setEditMarkup(e.target.value); setServerError(null); }} className="max-w-36" />
          </Field>
        ) : (
          <>
            <InstallmentTermRows
              rows={rows} errors={rowErrors} showErrors={submitted}
              onChangeRow={(key, patch) => setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)))}
              onAddRow={(m) => setRows((prev) => [...prev, makeRow(m ? String(m) : "")])}
              onRemoveRow={(key) => setRows((prev) => prev.filter((r) => r.key !== key))}
            />
            <p className="text-xs text-muted-foreground">{t("Admin.Money.rateContractHint")}</p>
          </>
        )}
        {hasPositiveMarkup && <Notice tone="warning">{t("Admin.Money.markupLegalityWarning")}</Notice>}
        <div className="space-y-1 pt-1">
          <Switch checked={active} disabled={Boolean(editing && linkedTerminal && !linkedTerminal.active && !active)} onCheckedChange={setActive} label={t("Admin.Money.channelActive")} />
          {editing && linkedTerminal && !linkedTerminal.active && (
            <p className="text-xs text-muted-foreground">{t("Admin.Money.linkedTerminalInactiveHint")}</p>
          )}
        </div>
        {serverError && <Notice tone="danger">{serverError}</Notice>}
      </form>
    </BottomSheet>
  );
}
