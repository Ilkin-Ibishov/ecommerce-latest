import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { formatAzn } from "@/lib/format-money";
import { useI18n } from "@/lib/i18n/context";
import {
  addChannelRate,
  formatPct,
  paymentChannelErrorKey,
  validateRateInputs,
  type PaymentChannel,
} from "./bank-channels-api";

interface Props {
  channel: PaymentChannel | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export function RateEditorSheet({ channel, onClose, onSaved }: Props) {
  const { t } = useI18n();
  const formId = useId();
  const pctRef = useRef<HTMLInputElement>(null);
  const fixedRef = useRef<HTMLInputElement>(null);
  const [pct, setPct] = useState("");
  const [fixed, setFixed] = useState("0");
  const [touched, setTouched] = useState({ pct: false, fixed: false });
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (!channel) return;
    setPct(channel.rate_set && channel.current_pct !== null ? String(channel.current_pct) : "");
    setFixed(channel.rate_set && channel.current_fixed_fee !== null ? String(channel.current_fixed_fee) : "0");
    setTouched({ pct: false, fixed: false });
    setSubmitted(false);
    setServerError(null);
  }, [channel]);

  const kind = channel?.kind ?? "pos";
  const check = validateRateInputs(pct, fixed, kind, false);
  const pctErr = (touched.pct || submitted) && check.pct ? t(check.pct) : undefined;
  const fixedErr = (touched.fixed || submitted) && check.fixed ? t(check.fixed) : undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!channel) return;
    setSubmitted(true);
    setServerError(null);
    if (check.pct) {
      pctRef.current?.focus();
      return;
    }
    if (check.fixed) {
      fixedRef.current?.focus();
      return;
    }
    if (check.parsedPct === null) return;
    setBusy(true);
    try {
      await addChannelRate(channel.id, check.parsedPct, check.parsedFixed);
      onSaved(t("Admin.Money.rateSaved"));
      onClose();
    } catch (err) {
      setServerError(t(paymentChannelErrorKey(err)));
    } finally {
      setBusy(false);
    }
  };

  const title = channel
    ? `${t("Admin.Money.rateModalTitle")} · ${channel.label}${channel.term_months ? ` (${channel.term_months} ${t("Admin.Money.monthsShort")})` : ""}`
    : t("Admin.Money.rateModalTitle");

  return (
    <BottomSheet
      open={channel !== null}
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={title}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy} className="min-h-11">
            {t("Admin.Common.cancel")}
          </Button>
          <Button type="submit" form={formId} disabled={busy} className="min-h-11">
            {t("Admin.Money.saveRate")}
          </Button>
        </div>
      }
    >
      {channel && (
        <form id={formId} onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
          <Notice tone="info">{t("Admin.Money.rateModalNote")}</Notice>

          <p className="text-sm text-muted-foreground">
            {t("Admin.Money.currentRateLabel")}:{" "}
            <strong className="tabular font-semibold text-ink">
              {channel.rate_set && channel.current_pct !== null
                ? `${formatPct(channel.current_pct)}${channel.current_fixed_fee ? ` ${t("Admin.Money.fixedFeeShort").replace("{amount}", formatAzn(channel.current_fixed_fee))}` : ""}`
                : t("Admin.Money.rateNotSet")}
            </strong>
          </p>

          <Field
            label={t("Admin.Money.pctLabel")}
            hint={t(kind === "pos" ? "Admin.Money.pctHintPosEdit" : "Admin.Money.pctHintInstallment")}
            error={pctErr}
            required
          >
            <Input
              ref={pctRef}
              name="pct"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={pct}
              onBlur={() => setTouched((s) => ({ ...s, pct: true }))}
              onChange={(e) => { setPct(e.target.value); setServerError(null); }}
            />
          </Field>

          <Field label={t("Admin.Money.fixedFeeLabel")} hint={t("Admin.Money.fixedFeeHint")} error={fixedErr}>
            <Input
              ref={fixedRef}
              name="fixed_fee"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={fixed}
              onBlur={() => setTouched((s) => ({ ...s, fixed: true }))}
              onChange={(e) => { setFixed(e.target.value); setServerError(null); }}
            />
          </Field>

          {check.parsedPct !== null && !check.pct && !check.fixed && (
            <p className="rounded-xl bg-muted/50 px-3.5 py-2.5 text-sm text-muted-foreground tabular">
              {t("Admin.Money.rateExample100").replace("{amount}", formatAzn(check.parsedPct + check.parsedFixed))}
            </p>
          )}

          {serverError && <Notice tone="danger">{serverError}</Notice>}
        </form>
      )}
    </BottomSheet>
  );
}
