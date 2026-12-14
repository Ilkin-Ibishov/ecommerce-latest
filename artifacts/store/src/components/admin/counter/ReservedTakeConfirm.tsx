import { AlertTriangle } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import type { ReservedTake } from "./till-checks";

// The cart takes units a customer has reserved: the seller confirms before payment, and the line
// is then marked reservation_override (S4 AC 13, rules 03-stock.md §3).
export function ReservedTakeConfirm({ takes, confirmed, disabled, onConfirmedChange }: {
  takes: ReservedTake[];
  confirmed: boolean;
  disabled: boolean;
  onConfirmedChange: (confirmed: boolean) => void;
}) {
  const { t } = useI18n();
  if (takes.length === 0) return null;
  const items = takes.map((r) => `${r.title} (${r.units})`).join(", ");
  return (
    <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
      <p id="reserved-take-warning" className="flex items-start gap-1.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        {t("Admin.Counter.reservedTakeWarning").replace("{items}", items)}
      </p>
      <div className="flex items-center gap-2">
        <input
          id="reserved-take-confirm"
          name="reserved_take_confirm"
          type="checkbox"
          checked={confirmed}
          disabled={disabled}
          aria-describedby="reserved-take-warning"
          onChange={(e) => onConfirmedChange(e.target.checked)}
          className="h-4 w-4 accent-primary"
        />
        <label htmlFor="reserved-take-confirm" className="font-medium">{t("Admin.Counter.reservedTakeConfirm")}</label>
      </div>
    </div>
  );
}
