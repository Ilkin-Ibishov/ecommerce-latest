import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/lib/i18n/context";
import {
  createPaymentChannels,
  paymentChannelErrorKey,
  updatePaymentChannel,
  validateRateInputs,
  type PaymentChannel,
} from "./bank-channels-api";

interface Props {
  open: boolean;
  editing: PaymentChannel | null;
  activePlansCount?: number;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export function PosTerminalSheet({ open, editing, activePlansCount = 0, onClose, onSaved }: Props) {
  const { t } = useI18n();
  const formId = useId();
  const bankRef = useRef<HTMLInputElement>(null);
  const labelRef = useRef<HTMLInputElement>(null);
  const pctRef = useRef<HTMLInputElement>(null);
  const fixedRef = useRef<HTMLInputElement>(null);

  const [bankName, setBankName] = useState("");
  const [label, setLabel] = useState("");
  const [pct, setPct] = useState("");
  const [fixedFee, setFixedFee] = useState("0");
  const [refundReturns, setRefundReturns] = useState(false);
  const [active, setActive] = useState(true);
  const [touched, setTouched] = useState({ bank: false, label: false, pct: false, fixed: false });
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);

  useEffect(() => {
    if (!open) return;
    setBankName(editing?.bank_name ?? "");
    setLabel(editing?.label ?? "");
    setPct("");
    setFixedFee("0");
    setRefundReturns(editing?.refund_returns_commission ?? false);
    setActive(editing?.active ?? true);
    setTouched({ bank: false, label: false, pct: false, fixed: false });
    setSubmitted(false);
    setServerError(null);
    setConfirmDeactivate(false);
  }, [open, editing]);

  const bankBad = bankName.trim() === "";
  const labelBad = label.trim() === "";
  const rateCheck = editing ? null : validateRateInputs(pct, fixedFee, "pos", true);
  const bankErr = (touched.bank || submitted) && bankBad ? t("Admin.Money.errRequired") : undefined;
  const labelErr = (touched.label || submitted) && labelBad ? t("Admin.Money.errRequired") : undefined;
  const pctErr = (touched.pct || submitted) && rateCheck?.pct ? t(rateCheck.pct) : undefined;
  const fixedErr = (touched.fixed || submitted) && rateCheck?.fixed ? t(rateCheck.fixed) : undefined;

  const performSave = async () => {
    setBusy(true);
    try {
      if (editing) {
        const res = await updatePaymentChannel(editing.id, {
          bank_name: bankName.trim(),
          label: label.trim(),
          refund_returns_commission: refundReturns,
          active,
        });
        const cascaded = res.deactivated_plans_count ?? 0;
        onSaved(
          cascaded > 0
            ? t("Admin.Money.channelUpdatedWithCascade").replace("{count}", String(cascaded))
            : t("Admin.Money.channelUpdated"),
        );
      } else {
        await createPaymentChannels({
          kind: "pos",
          bank_name: bankName.trim(),
          label: label.trim(),
          refund_returns_commission: refundReturns,
          active,
          pct: rateCheck?.parsedPct ?? null,
          fixed_fee: rateCheck?.parsedPct === null ? 0 : (rateCheck?.parsedFixed ?? 0),
        });
        onSaved(t("Admin.Money.channelCreated"));
      }
      onClose();
    } catch (err) {
      setServerError(t(paymentChannelErrorKey(err)));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setServerError(null);
    if (bankBad) { bankRef.current?.focus(); return; }
    if (labelBad) { labelRef.current?.focus(); return; }
    if (rateCheck?.pct) { pctRef.current?.focus(); return; }
    if (rateCheck?.fixed) { fixedRef.current?.focus(); return; }
    if (editing && editing.active && !active && activePlansCount > 0) {
      setConfirmDeactivate(true);
      return;
    }
    void performSave();
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title={t(editing ? "Admin.Money.editTerminal" : "Admin.Money.addTerminal")}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy} className="min-h-11">{t("Admin.Common.cancel")}</Button>
          <Button type="submit" form={formId} disabled={busy} className="min-h-11">{t("Admin.Common.save")}</Button>
        </div>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="space-y-4">
        <Field label={t("Admin.Money.terminalBankLabel")} error={bankErr} required>
          <Input
            ref={bankRef} name="bank_name" maxLength={80} autoComplete="off"
            placeholder={t("Admin.Money.terminalBankPlaceholder")} value={bankName}
            onBlur={() => setTouched((s) => ({ ...s, bank: true }))}
            onChange={(e) => { setBankName(e.target.value); setServerError(null); }}
          />
        </Field>
        <Field label={t("Admin.Money.terminalLabel")} error={labelErr} required>
          <Input
            ref={labelRef} name="label" maxLength={80} autoComplete="off"
            placeholder={t("Admin.Money.terminalLabelPlaceholder")} value={label}
            onBlur={() => setTouched((s) => ({ ...s, label: true }))}
            onChange={(e) => { setLabel(e.target.value); setServerError(null); }}
          />
        </Field>
        {!editing && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("Admin.Money.pctLabel")} hint={t("Admin.Money.pctHintPos")} error={pctErr}>
              <Input
                ref={pctRef} name="pct" type="text" inputMode="decimal" autoComplete="off" placeholder="1.8" value={pct}
                onBlur={() => setTouched((s) => ({ ...s, pct: true }))}
                onChange={(e) => { setPct(e.target.value); setServerError(null); }}
              />
            </Field>
            <Field label={t("Admin.Money.fixedFeeLabel")} hint={t("Admin.Money.fixedFeeHint")} error={fixedErr}>
              <Input
                ref={fixedRef} name="fixed_fee" type="text" inputMode="decimal" autoComplete="off" value={fixedFee}
                onBlur={() => setTouched((s) => ({ ...s, fixed: true }))}
                onChange={(e) => { setFixedFee(e.target.value); setServerError(null); }}
              />
            </Field>
          </div>
        )}
        <Checkbox checked={refundReturns} onChange={(e) => setRefundReturns(e.target.checked)} label={t("Admin.Money.refundReturnsCommission")} />
        <div className="pt-1">
          <Switch checked={active} onCheckedChange={setActive} label={t("Admin.Money.channelActive")} />
        </div>
        {serverError && <Notice tone="danger">{serverError}</Notice>}
      </form>
      <ConfirmDialog
        open={confirmDeactivate}
        title={t("Admin.Money.deactivateTerminalTitle")}
        message={t("Admin.Money.deactivateTerminalBody").replace("{count}", String(activePlansCount))}
        confirmLabel={t("Admin.Money.deactivateConfirm")}
        destructive
        onCancel={() => setConfirmDeactivate(false)}
        onConfirm={() => { setConfirmDeactivate(false); void performSave(); }}
      />
    </BottomSheet>
  );
}
