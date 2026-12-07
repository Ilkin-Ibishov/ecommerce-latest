import { useI18n } from "@/lib/i18n/context";
import { SummaryCard } from "./SummaryCard";

interface Props {
  loading: boolean;
  outOfStock: number;
  lowStock: number;
  healthyStock: number;
  deficitCount: number;
}

export function InventorySummary({ loading, outOfStock, lowStock, healthyStock, deficitCount }: Props) {
  const { t } = useI18n();
  return loading ? (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      {[...Array(4)].map((_, i) => (
        <div key={i} className="bg-card border border-border rounded-xl p-4 space-y-2">
          <div className="h-3 w-20 bg-muted animate-pulse rounded" />
          <div className="h-8 w-12 bg-muted animate-pulse rounded" />
        </div>
      ))}
    </div>
  ) : (
    <div data-testid="inventory-summary" className="grid grid-cols-2 md:grid-cols-4 gap-4">
      <SummaryCard
        label={t("Admin.Inventory.outOfStock")}
        value={outOfStock}
        color={outOfStock > 0 ? "text-red-400" : "text-muted-foreground"}
        sub={outOfStock > 0 ? t("Admin.Inventory.needsRestocking") : t("Admin.Inventory.allInStock")}
      />
      <SummaryCard
        label={t("Admin.Inventory.lowStock")}
        value={lowStock}
        color={lowStock > 0 ? "text-amber-500" : "text-muted-foreground"}
        sub={t("Admin.Inventory.lessThanTen")}
      />
      <SummaryCard
        label={t("Admin.Inventory.healthyStock")}
        value={healthyStock}
        color="text-green-400"
        sub={t("Admin.Inventory.tenPlusUnits")}
      />
      <SummaryCard
        label={t("Admin.Inventory.promisesExceed")}
        value={deficitCount}
        color={deficitCount > 0 ? "text-destructive" : "text-muted-foreground"}
        sub={deficitCount > 0 ? t("Admin.Inventory.countBelowReservations") : t("Admin.Inventory.noDeficit")}
      />
    </div>
  );
}
