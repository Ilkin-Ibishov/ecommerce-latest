import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

const DATE_INPUT =
  "h-11 min-w-0 flex-1 rounded-[10px] border border-input bg-background px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring sm:flex-none md:h-10";

/** The orders list's from–to day pickers; one copy for the list bar and the phone Filtr sheet (#943 A2). */
export function DateRangeInputs({ from, to, onChange, className }: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <input type="date" aria-label={t("Admin.Orders.fromDate")} value={from} onChange={(e) => onChange(e.target.value, to)} className={DATE_INPUT} />
      <span aria-hidden="true" className="text-subtle">–</span>
      <input type="date" aria-label={t("Admin.Orders.toDate")} value={to} onChange={(e) => onChange(from, e.target.value)} className={DATE_INPUT} />
    </div>
  );
}
