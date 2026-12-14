import { Input } from "@/components/ui/input";
import { Money } from "@/components/ui/money";
import { useI18n } from "@/lib/i18n/context";
import { DENOMINATIONS, countTotal, type CountDraft, type Denomination } from "./cash-api";

// A blind count by notes and coins (rules §6): the person types how many of each, and sees only their own total.
export function DenominationCount({ value, onChange, disabled = false }: {
  value: CountDraft;
  onChange: (next: CountDraft) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const set = (d: Denomination, v: string) => onChange({ ...value, [d]: v.replace(/[^0-9]/g, "") });
  return (
    <fieldset className="space-y-3" disabled={disabled}>
      <legend className="mb-3 text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Cash.countLegend")}</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
        {DENOMINATIONS.map((d) => {
          const id = `cash-count-${d.replace(".", "-")}`;
          const label = Number(d) >= 1 ? t("Admin.Cash.note").replace("{value}", d) : t("Admin.Cash.coin").replace("{value}", String(Math.round(Number(d) * 100)));
          return (
            <div key={d} className="space-y-1 rounded-[10px] bg-muted p-2.5">
              <label htmlFor={id} className="block text-xs font-medium text-text-2">{label}</label>
              <Input id={id} name={id} type="text" inputMode="numeric" autoComplete="off" enterKeyHint="next"
                value={value[d] ?? ""} onChange={(e) => set(d, e.target.value)} placeholder="0" className="tabular h-11 bg-background text-right text-base" />
            </div>
          );
        })}
      </div>
      <p className="flex items-baseline justify-between gap-3 border-t border-border pt-3 text-sm text-text-2" aria-live="polite">
        {t("Admin.Cash.countTotal")} <Money value={countTotal(value)} className="text-xl font-semibold tracking-[-0.02em] text-ink" />
      </p>
    </fieldset>
  );
}
