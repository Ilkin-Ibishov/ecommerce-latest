import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useI18n } from "@/lib/i18n/context";
import { parseWholeInt, paymentChannelErrorKey, saveInstallmentDefault } from "./bank-channels-api";

const PRESETS = [3, 6, 12, 18] as const;

interface Props {
  value: number | null;
  onSaved: (next: number | null) => void;
}

export function InstallmentDefaultCard({ value, onSaved }: Props) {
  const { t } = useI18n();
  const headingId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<"none" | "max">(value === null ? "none" : "max");
  const [months, setMonths] = useState<string>(value === null ? "6" : String(value));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  useEffect(() => {
    setMode(value === null ? "none" : "max");
    if (value !== null) setMonths(String(value));
    setTouched(false);
  }, [value]);

  const parsed = parseWholeInt(months);
  const invalidMonths = mode === "max" && (parsed === null || parsed < 1 || parsed > 36);
  const showError = touched && invalidMonths;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setStatus(null);
    if (invalidMonths) {
      inputRef.current?.focus();
      return;
    }
    const next = mode === "none" ? null : parsed;
    setBusy(true);
    try {
      const res = await saveInstallmentDefault(next);
      onSaved(res.installment_default_months);
      setStatus({ tone: "success", text: t("Admin.Money.defaultInstallmentSaved") });
    } catch (err) {
      setStatus({ tone: "danger", text: t(paymentChannelErrorKey(err)) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void submit(e)}
      aria-labelledby={headingId}
      noValidate
      className="space-y-4 rounded-2xl border border-border bg-card p-4 md:p-5"
    >
      <div className="space-y-1">
        <h3 id={headingId} className="text-base font-semibold text-ink [text-wrap:balance]">
          {t("Admin.Money.defaultInstallmentTitle")}
        </h3>
        <p className="text-sm text-muted-foreground">{t("Admin.Money.defaultInstallmentHint")}</p>
      </div>

      <SegmentedControl
        aria-label={t("Admin.Money.defaultInstallmentTitle")}
        value={mode}
        onValueChange={(next) => {
          setMode(next);
          setStatus(null);
        }}
        options={[
          { value: "none", label: t("Admin.Money.defaultInstallmentNone") },
          { value: "max", label: t("Admin.Money.defaultInstallmentMax") },
        ]}
      />

      {mode === "max" && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((m) => (
              <Button
                key={m}
                type="button"
                variant={months.trim() === String(m) ? "default" : "outline"}
                size="sm"
                className="min-h-11 px-3.5 md:min-h-9"
                onClick={() => {
                  setMonths(String(m));
                  setTouched(false);
                  setStatus(null);
                }}
              >
                {m} {t("Admin.Money.monthsShort")}
              </Button>
            ))}
          </div>
          <Field
            label={t("Admin.Money.defaultInstallmentMonthsLabel")}
            error={showError ? t("Admin.Money.errTermMonths") : undefined}
            required
          >
            <Input
              ref={inputRef}
              name="installment_default_months"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={months}
              onBlur={() => setTouched(true)}
              onChange={(e) => {
                setMonths(e.target.value);
                setStatus(null);
              }}
              className="max-w-36"
            />
          </Field>
        </div>
      )}

      {status && <Notice tone={status.tone}>{status.text}</Notice>}

      <div className="flex justify-start">
        <Button type="submit" disabled={busy} className="min-h-11 md:min-h-10">
          {t("Admin.Money.defaultInstallmentSave")}
        </Button>
      </div>
    </form>
  );
}
