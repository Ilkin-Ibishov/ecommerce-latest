import { useI18n } from "@/lib/i18n/context";
import { StatTile } from "@/components/ui/stat-tile";
import { Skeleton } from "@/components/ui/skeleton";

interface Props {
  loading: boolean;
  outOfStock: number;
  lowStock: number;
  healthyStock: number;
  deficitCount: number;
}

/** Four stock figures: out (red), low (amber), enough (ink), set aside over stock (red). */
export function InventorySummary({ loading, outOfStock, lowStock, healthyStock, deficitCount }: Props) {
  const { t } = useI18n();
  return loading ? (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4" aria-hidden="true">
      {[...Array(4)].map((_, i) => (
        <div key={i} className="space-y-3 rounded-2xl bg-muted p-4 md:p-5">
          <Skeleton className="h-3 w-20 rounded" />
          <Skeleton className="h-7 w-12 rounded" />
        </div>
      ))}
    </div>
  ) : (
    <div data-testid="inventory-summary" className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
      <StatTile size="lg"
        index={0}
        label={t("Admin.Inventory.outOfStock")}
        value={outOfStock}
        tone={outOfStock > 0 ? "text-destructive" : "text-foreground"}
        hint={outOfStock > 0 ? t("Admin.Inventory.needsRestocking") : t("Admin.Inventory.allInStock")}
      />
      <StatTile size="lg"
        index={1}
        label={t("Admin.Inventory.lowStock")}
        value={lowStock}
        tone={lowStock > 0 ? "text-warning" : "text-foreground"}
        hint={t("Admin.Inventory.lessThanTen")}
      />
      <StatTile size="lg"
        index={2}
        label={t("Admin.Inventory.healthyStock")}
        value={healthyStock}
        tone="text-foreground"
        hint={t("Admin.Inventory.tenPlusUnits")}
      />
      <StatTile size="lg"
        index={3}
        label={t("Admin.Inventory.promisesExceed")}
        value={deficitCount}
        tone={deficitCount > 0 ? "text-destructive" : "text-foreground"}
        hint={deficitCount > 0 ? t("Admin.Inventory.countBelowReservations") : t("Admin.Inventory.noDeficit")}
      />
    </div>
  );
}
