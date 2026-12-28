import { useI18n } from "@/lib/i18n/context";
import { unitLabel } from "@/lib/unit-label";
import type { VariantItem } from "./types";

export function VariantSummary({ variant: v }: { variant: VariantItem }) {
  const { t } = useI18n();
  const isArchived = Boolean(v.archived_at);
  return (
    <div className="flex min-w-0 items-start gap-3 sm:items-center">
      <span className={`shrink-0 px-2 py-0.5 rounded text-xs font-semibold ${isArchived ? "bg-muted text-muted-foreground" : v.is_default ? "bg-primary/10 text-brand" : "bg-muted text-muted-foreground"}`}>
        {isArchived ? t("Admin.Variants.archived") : v.is_default ? t("Admin.Variants.default") : t("Admin.Variants.variant")}
      </span>
      <div className="min-w-0">
        {Array.isArray(v.options) && v.options.length > 0 && (
          <div className="mb-1 flex flex-wrap gap-1">
            {v.options.map((opt) => (
              <span key={opt.option_value_id} className="rounded bg-primary/10 px-2 py-0.5 text-xs font-medium text-foreground">
                {opt.option_type_name ? `${opt.option_type_name}: ${opt.value}` : opt.value}
              </span>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-2">
          <span className="break-all font-mono text-sm font-medium">{v.sku || t("Admin.Variants.noSku")}</span>
          {v.barcode && <span className="text-xs text-muted-foreground font-mono">[{v.barcode}]</span>}
        </div>
        <span className="text-xs text-muted-foreground">
          {Number(v.price).toFixed(2)} AZN • {unitLabel(t, v.unit_of_measure)}
          {v.track_stock === false ? ` • ${t("Admin.Variants.untracked")}` : v.low_stock_threshold != null ? ` • ${t("Admin.Variants.threshold").replace("{value}", String(v.low_stock_threshold))}` : ""}
        </span>
      </div>
    </div>
  );
}
