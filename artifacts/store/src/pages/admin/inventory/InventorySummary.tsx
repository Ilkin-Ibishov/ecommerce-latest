import { useI18n } from "@/lib/i18n/context";
import { SummaryCard } from "./SummaryCard";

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
        <div key={i} className="space-y-3 rounded-2xl bg-secondary p-4 sm:p-5">
          <div className="d-skeleton h-3 w-20 rounded" />
          <div className="d-skeleton h-7 w-12 rounded" />
        </div>
      ))}
    </div>
  ) : (
    <div data-testid="inventory-summary" className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
      <SummaryCard
        index={0}
        label={t("Admin.Inventory.outOfStock")}
        value={outOfStock}
        color={outOfStock > 0 ? "text-destructive" : "text-foreground"}
        sub={outOfStock > 0 ? t("Admin.Inventory.needsRestocking") : t("Admin.Inventory.allInStock")}
      />
      <SummaryCard
        index={1}
        label={t("Admin.Inventory.lowStock")}
        value={lowStock}
        color={lowStock > 0 ? "text-warning" : "text-foreground"}
        sub={t("Admin.Inventory.lessThanTen")}
      />
      <SummaryCard
        index={2}
        label={t("Admin.Inventory.healthyStock")}
        value={healthyStock}
        color="text-foreground"
        sub={t("Admin.Inventory.tenPlusUnits")}
      />
      <SummaryCard
        index={3}
        label={t("Admin.Inventory.promisesExceed")}
        value={deficitCount}
        color={deficitCount > 0 ? "text-destructive" : "text-foreground"}
        sub={deficitCount > 0 ? t("Admin.Inventory.countBelowReservations") : t("Admin.Inventory.noDeficit")}
      />
    </div>
  );
}
