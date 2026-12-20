import { useI18n } from "@/lib/i18n/context";

export interface MarginKpiData {
  total_revenue: number;
  total_cogs: number;
  total_gross_margin: number;
  total_margin_percent: number;
  total_units_sold: number;
  total_unpriced_units?: number;
  /** #495: what the shop paid Bolt, Wolt and the post in the period. */
  total_delivery_service_cost?: number | null;
}

export function MarginKpis({ kpis }: { kpis: MarginKpiData }) {
  const { t } = useI18n();

  const isPositive = kpis.total_gross_margin >= 0;

  return (
    <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
      <div className="bg-card border border-border rounded-xl p-4">
        <span className="text-xs text-muted-foreground uppercase tracking-wider block mb-1">
          {t("Admin.Margins.revenue")}
        </span>
        <span className="text-2xl font-bold font-mono text-foreground">
          {Number(kpis.total_revenue).toFixed(2)} AZN
        </span>
      </div>

      <div className="bg-card border border-border rounded-xl p-4">
        <span className="text-xs text-muted-foreground uppercase tracking-wider block mb-1">
          {t("Admin.Margins.cogs")}
        </span>
        <span className="text-2xl font-bold font-mono text-muted-foreground">
          {Number(kpis.total_cogs).toFixed(2)} AZN
        </span>
      </div>

      <div className="bg-card border border-border rounded-xl p-4">
        <span className="text-xs text-muted-foreground uppercase tracking-wider block mb-1">
          {t("Admin.Margins.grossMargin")}
        </span>
        <span className={`text-2xl font-bold font-mono ${isPositive ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"}`}>
          {Number(kpis.total_gross_margin).toFixed(2)} AZN
        </span>
      </div>

      <div className="bg-card border border-border rounded-xl p-4">
        <span className="text-xs text-muted-foreground uppercase tracking-wider block mb-1">
          {t("Admin.Margins.marginPercent")}
        </span>
        <span className={`text-2xl font-bold font-mono ${isPositive ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"}`}>
          {Number(kpis.total_cogs) <= 0 && Number(kpis.total_revenue) > 0 ? (
            <span title={t("Admin.Margins.costMissing")} className="text-muted-foreground">—</span>
          ) : (
            `${Number(kpis.total_margin_percent).toFixed(1)}%`
          )}
        </span>
      </div>

      <div className="bg-card border border-border rounded-xl p-4 col-span-2 md:col-span-1">
        <span className="text-xs text-muted-foreground uppercase tracking-wider block mb-1">
          {t("Admin.Margins.unitsSold")}
        </span>
        <span className="text-2xl font-bold font-mono text-foreground">
          {kpis.total_units_sold}
        </span>
      </div>

      {(kpis.total_delivery_service_cost === null || Number(kpis.total_delivery_service_cost ?? 0) > 0) && (
        <div className="bg-card border border-border rounded-xl p-4 col-span-2 md:col-span-1">
          <span className="text-xs text-muted-foreground uppercase tracking-wider block mb-1" title={t("Admin.Margins.deliveryServicesHint")}>
            {t("Admin.Margins.deliveryServices")}
          </span>
          <span className="text-2xl font-bold font-mono text-muted-foreground">
            {kpis.total_delivery_service_cost === null
              ? <span title={t("Admin.Margins.deliveryServicesUnknown")}>—</span>
              : `${Number(kpis.total_delivery_service_cost).toFixed(2)} AZN`}
          </span>
        </div>
      )}
    </div>
  );
}
