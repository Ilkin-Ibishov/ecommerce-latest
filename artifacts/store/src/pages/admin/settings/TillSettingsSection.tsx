import { useEffect, useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { StickyActionBar } from "@/components/ui/sticky-action-bar";
import { cn } from "@/lib/utils";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";

interface TillSettings {
  discount_limit_pct: number;
  allow_above_list: boolean;
  above_list_max_pct: number | null;
  debt_default_limit: number;
  debt_overdue_days: number;
  debt_cap_enabled: boolean;
  debt_cap_amount: number;
  card_to_card_label: string | null;
  courier_debt_limit: number;
  allow_zero_price_sale?: boolean;
}
type Form = Record<"discount" | "aboveMax" | "debtLimit" | "overdueDays" | "capAmount" | "courierLimit" | "label", string> &
  { allowAbove: boolean; capEnabled: boolean; allowZeroPriceSale: boolean };

const toForm = (s: TillSettings): Form => ({
  discount: String(s.discount_limit_pct), aboveMax: s.above_list_max_pct === null ? "" : String(s.above_list_max_pct),
  debtLimit: String(s.debt_default_limit), overdueDays: String(s.debt_overdue_days), capAmount: String(s.debt_cap_amount),
  courierLimit: String(s.courier_debt_limit),
  label: s.card_to_card_label ?? "", allowAbove: s.allow_above_list, capEnabled: s.debt_cap_enabled,
  allowZeroPriceSale: s.allow_zero_price_sale === true,
});
const num = (v: string) => (v.trim() === "" ? NaN : Number(v.replace(",", ".")));

// The owner's till limits (S6 AC 19-21): seller discount and price raise, debt limit, overdue days, store cap,
// and the card-to-card text the till shows. Saved on its own, apart from the site settings form.
export default function TillSettingsSection({ onDirtyChange }: { onDirtyChange?: (dirty: boolean) => void }) {
  const { t } = useI18n();
  const zeroHintId = useId();
  const [form, setForm] = useState<Form | null>(null);
  const [saved, setSaved] = useState<Form | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    adminJson<TillSettings>(apiUrl("/admin/counter/settings")).then((s) => {
      setForm(toForm(s));
      setSaved(toForm(s));
    }).catch(() => setMessage({ text: t("Admin.Common.error"), error: true }));
  }, [t]);

  const dirty = form !== null && saved !== null && JSON.stringify(form) !== JSON.stringify(saved);
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  if (!form) return message ? <p role="alert" className="text-destructive">{message.text}</p> : null;
  const set = (patch: Partial<Form>) => {
    setForm({ ...form, ...patch });
    setMessage(null);
  };
  const discount = num(form.discount);
  const discountBad = !(discount >= 0 && discount <= 30);
  const aboveBad = form.aboveMax.trim() !== "" && !(num(form.aboveMax) >= 0);
  const days = num(form.overdueDays);
  const daysBad = !(Number.isInteger(days) && days >= 1 && days <= 3650);
  const limitBad = !(num(form.debtLimit) >= 0);
  const capBad = !(num(form.capAmount) >= 0);
  const courierBad = !(num(form.courierLimit) >= 0);
  const invalid = discountBad || aboveBad || daysBad || limitBad || capBad || courierBad || form.label.length > 80;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (invalid) return;
    setBusy(true);
    setMessage(null);
    try {
      const stored = await adminJson<TillSettings>(apiUrl("/admin/counter/settings"), {
        method: "PUT",
        body: JSON.stringify({
          discount_limit_pct: discount, allow_above_list: form.allowAbove,
          above_list_max_pct: form.aboveMax.trim() === "" ? null : num(form.aboveMax),
          debt_default_limit: num(form.debtLimit), debt_overdue_days: days, debt_cap_enabled: form.capEnabled,
          debt_cap_amount: num(form.capAmount), card_to_card_label: form.label.trim() === "" ? null : form.label.trim(),
          courier_debt_limit: num(form.courierLimit),
          allow_zero_price_sale: form.allowZeroPriceSale,
        }),
      });
      setForm(toForm(stored));
      setSaved(toForm(stored));
      setMessage({ text: t("Admin.Counter.tillSettingsSaved"), error: false });
    } catch {
      setMessage({ text: t("Admin.Common.error"), error: true });
    } finally {
      setBusy(false);
    }
  };

  const bad = t("Admin.Counter.splitBadAmount");
  return (
    <form onSubmit={(e) => void save(e)} className="max-w-xl space-y-4 rounded-xl border border-border p-4" noValidate>
      <h2 className="text-lg font-semibold">{t("Admin.Counter.tillSettingsTitle")}</h2>
      <Field label={t("Admin.Counter.setDiscountPct")} hint={t("Admin.Counter.setDiscountHint")} error={discountBad ? bad : undefined}>
        <Input inputMode="decimal" value={form.discount} onChange={(e) => set({ discount: e.target.value })} />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.allowAbove} onChange={(e) => set({ allowAbove: e.target.checked })} />
        {t("Admin.Counter.setAllowAbove")}
      </label>
      {form.allowAbove && (
        <Field label={t("Admin.Counter.setAboveMax")} hint={t("Admin.Counter.setAboveMaxHint")} error={aboveBad ? bad : undefined}>
          <Input inputMode="decimal" value={form.aboveMax} onChange={(e) => set({ aboveMax: e.target.value })} />
        </Field>
      )}
      <Field label={t("Admin.Counter.setDebtLimit")} hint={t("Admin.Counter.setDebtLimitHint")} error={limitBad ? bad : undefined}>
        <Input inputMode="decimal" value={form.debtLimit} onChange={(e) => set({ debtLimit: e.target.value })} />
      </Field>
      <Field label={t("Admin.Counter.setOverdueDays")} error={daysBad ? bad : undefined}>
        <Input inputMode="numeric" value={form.overdueDays} onChange={(e) => set({ overdueDays: e.target.value })} />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.capEnabled} onChange={(e) => set({ capEnabled: e.target.checked })} />
        {t("Admin.Counter.setCapEnabled")}
      </label>
      {form.capEnabled && (
        <Field label={t("Admin.Counter.setCapAmount")} error={capBad ? bad : undefined}>
          <Input inputMode="decimal" value={form.capAmount} onChange={(e) => set({ capAmount: e.target.value })} />
        </Field>
      )}
      <Field label={t("Admin.Counter.setCourierDebtLimit")} hint={t("Admin.Counter.setCourierDebtLimitHint")} error={courierBad ? bad : undefined}>
        <Input inputMode="decimal" value={form.courierLimit} onChange={(e) => set({ courierLimit: e.target.value })} />
      </Field>
      <Field label={t("Admin.Counter.setCardToCardLabel")} hint={t("Admin.Counter.setCardToCardHint")}>
        <Input value={form.label} maxLength={80} onChange={(e) => set({ label: e.target.value })} />
      </Field>
      <div className="space-y-1">
        <Checkbox
          checked={form.allowZeroPriceSale}
          onChange={(e) => set({ allowZeroPriceSale: e.target.checked })}
          aria-describedby={zeroHintId}
          label={t("Admin.Counter.setAllowZeroPriceSale")}
        />
        <p id={zeroHintId} className="pl-6 text-xs text-muted-foreground">
          {t("Admin.Counter.setAllowZeroPriceSaleHint")}
        </p>
      </div>
      <StickyActionBar className="-mb-4 flex items-center justify-between gap-3 rounded-b-xl md:-mx-4 md:px-4">
        <p role="status" className={cn("min-w-0 text-[13px]", message ? (message.error ? "text-destructive" : "text-success") : "font-medium text-warning")}>
          {message ? message.text : dirty ? t("Admin.StockUi.common.unsaved") : ""}
        </p>
        <Button type="submit" disabled={busy || invalid}>{t("Admin.Counter.tillSettingsSave")}</Button>
      </StickyActionBar>
    </form>
  );
}
