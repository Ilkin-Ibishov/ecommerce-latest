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
      <legend className="text-sm font-semibold">{t("Admin.Cash.countLegend")}</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {DENOMINATIONS.map((d) => {
          const id = `cash-count-${d.replace(".", "-")}`;
          const label = Number(d) >= 1 ? t("Admin.Cash.note").replace("{value}", d) : t("Admin.Cash.coin").replace("{value}", String(Math.round(Number(d) * 100)));
          return (
            <div key={d} className="space-y-1">
              <label htmlFor={id} className="block text-xs font-medium">{label}</label>
              <Input id={id} name={id} type="text" inputMode="numeric" autoComplete="off" enterKeyHint="next"
                value={value[d] ?? ""} onChange={(e) => set(d, e.target.value)} placeholder="0" />
            </div>
          );
        })}
      </div>
      <p className="text-sm" aria-live="polite">
        {t("Admin.Cash.countTotal")} <Money value={countTotal(value)} className="font-semibold" />
      </p>
    </fieldset>
  );
}
