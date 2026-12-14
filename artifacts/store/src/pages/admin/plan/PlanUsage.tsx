import { useI18n } from "@/lib/i18n/context";
import { DPanel } from "@/components/admin/stock-ui/DPanel";
import { DProgress } from "@/components/admin/stock-ui/DProgress";
import { cn } from "@/lib/utils";

interface Row {
  label: string;
  usage: number;
  /** null = no limit, so no bar. */
  limit: number | null;
}

/** "Usage" panel: one line per limit with a bar that turns amber near the limit and red at it. */
export function PlanUsage({ rows }: { rows: Row[] }) {
  const { t } = useI18n();
  return (
    <DPanel title={t("Admin.Plan.usageTitle")}>
      <ul className="space-y-4">
        {rows.map((row) => {
          const pct = row.limit ? (row.usage / row.limit) * 100 : 0;
          const tone = pct >= 100 ? "danger" : pct >= 85 ? "warning" : "ink";
          return (
            <li key={row.label} className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="text-foreground tabular-nums">{row.label}</span>
                {row.limit !== null && pct >= 85 && (
                  <span className={cn("text-xs font-medium", pct >= 100 ? "text-destructive" : "text-warning")}>
                    {t("Admin.StockUi.plan.nearLimit")}
                  </span>
                )}
              </div>
              {row.limit !== null && <DProgress value={pct} label={row.label} tone={tone} size="sm" />}
            </li>
          );
        })}
      </ul>
    </DPanel>
  );
}
