import { Money } from "@/components/ui/money";
import { useI18n } from "@/lib/i18n/context";
import { PERIOD_KEYS, type CashBoxState, type PeriodKey } from "./cash-api";

// The owner's view of the period (S7 AC 13): where expected cash comes from. A seller never gets these
// numbers from the API, so this is drawn only when they are present.
export function CashPeriodSummary({ state }: { state: CashBoxState }) {
  const { t } = useI18n();
  if (state.expected === undefined) return null;
  const keys = Object.keys(PERIOD_KEYS) as PeriodKey[];
  return (
    <section className="d-rise space-y-4 rounded-2xl bg-muted p-4 text-sm md:p-6">
      <p className="flex flex-col gap-1">
        <span className="text-muted-foreground">{t("Admin.Cash.expected")}</span>
        <Money value={state.expected} className="text-[28px] font-semibold leading-tight tracking-[-0.02em] text-ink md:text-[32px]" />
      </p>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 border-t border-border pt-3 text-text-2">
        <dt>{t("Admin.Cash.opening")}</dt>
        <dd className="text-right text-ink"><Money value={state.opening} /></dd>
        {keys.map((k) => (
          <div key={k} className="contents">
            <dt>{t(PERIOD_KEYS[k])}</dt>
            <dd className="text-right text-ink"><Money value={state.period?.[k] ?? 0} signed /></dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
