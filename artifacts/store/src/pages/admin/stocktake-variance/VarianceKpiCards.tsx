import { TrendingDown, ShieldAlert, Layers } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import type { StocktakeVarianceResponse } from "./types";

/** KPI Cards: §8 Shrinkage in Manat & §7.3 Unvalued units */
export function VarianceKpiCards({ summary }: { summary: StocktakeVarianceResponse["summary"] }) {
  const { t } = useI18n();
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      <div className="p-5 rounded-2xl border border-border bg-card shadow-sm space-y-1">
        <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground uppercase">
          <TrendingDown size={16} className="text-destructive" />
          <span>{t("Admin.Stocktakes.shrinkage")}</span>
        </div>
        <div className="text-2xl font-bold text-foreground font-mono">
          {summary.shrinkage_value.toFixed(2)} ₼
        </div>
        <p className="text-[11px] text-muted-foreground">{t("Admin.Stocktakes.shrinkageHint")}</p>
      </div>

      <div
        className={`p-5 rounded-xl border shadow-sm space-y-1 ${
          summary.unvalued_shrinkage_units > 0
            ? "bg-amber-500/10 border-amber-500/30 text-amber-900 dark:text-amber-200"
            : "bg-card border-border"
        }`}
      >
        <div className="flex items-center gap-2 text-xs font-semibold uppercase">
          <ShieldAlert size={16} className="text-amber-500" />
          <span>{t("Admin.Stocktakes.unvaluedShrinkage")}</span>
        </div>
        <div className="text-2xl font-bold font-mono">{t("Admin.Stocktakes.unvaluedUnits").replace("{count}", String(summary.unvalued_shrinkage_units))}</div>
        <p className="text-[11px] opacity-80">{t("Admin.Stocktakes.unvaluedHint")}</p>
      </div>

      <div className="p-5 rounded-2xl border border-border bg-card shadow-sm space-y-1">
        <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground uppercase">
          <span>{t("Admin.Stocktakes.coverage")}</span>
        </div>
        <div className="text-2xl font-bold text-foreground font-mono">
          {t("Admin.Stocktakes.countedKpi").replace("{count}", String(summary.total_items_counted))}
        </div>
        <p className="text-[11px] text-muted-foreground">
          {t("Admin.Stocktakes.uncountedKpi").replace("{count}", String(summary.uncounted_variants_count))}
        </p>
      </div>

      <div className="p-5 rounded-2xl border border-border bg-card shadow-sm space-y-1">
        <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground uppercase">
          <Layers size={16} className="text-brand" />
          <span>{t("Admin.Stocktakes.conflicts")}</span>
        </div>
        <div
          className={`text-2xl font-bold font-mono ${
            summary.unresolved_conflicts_count > 0 ? "text-amber-500" : "text-emerald-500"
          }`}
        >
          {summary.unresolved_conflicts_count}
        </div>
        <p className="text-[11px] text-muted-foreground">{t("Admin.Stocktakes.conflictsHint")}</p>
      </div>
    </div>
  );
}
