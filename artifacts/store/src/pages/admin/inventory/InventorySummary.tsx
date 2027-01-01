import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n/context";
import { StatTile } from "@/components/ui/stat-tile";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { Filter } from "./types";

interface Props {
  loading: boolean;
  outOfStock: number;
  lowStock: number;
  healthyStock: number;
  deficitCount: number;
  /** #943 A2: the figures are the filters; a tap on the chosen one goes back to all. */
  filter?: Filter;
  onFilter?: (next: Filter) => void;
}

/** Four stock figures: out (red), low (amber), enough (ink), set aside over stock (red). */
export function InventorySummary({ loading, outOfStock, lowStock, healthyStock, deficitCount, filter, onFilter }: Props) {
  const { t } = useI18n();
  // A tile wrapped in a button when the page lets the figures filter the list.
  const pick = (key: Filter, tile: ReactNode) => !onFilter ? tile : (
    <button
      key={key}
      type="button"
      aria-pressed={filter === key}
      onClick={() => onFilter(filter === key ? "all" : key)}
      className={cn(
        "rounded-2xl text-left transition-shadow duration-[120ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        filter === key && "ring-2 ring-ink",
      )}
    >
      {tile}
    </button>
  );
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
      {pick("out_of_stock", (
      <StatTile size="lg" as={onFilter ? "span" : undefined}
        index={0}
        label={t("Admin.Inventory.outOfStock")}
        value={outOfStock}
        tone={outOfStock > 0 ? "text-destructive" : "text-foreground"}
        hint={outOfStock > 0 ? t("Admin.Inventory.needsRestocking") : t("Admin.Inventory.allInStock")}
      />
      ))}
      {pick("low_stock", (
      <StatTile size="lg" as={onFilter ? "span" : undefined}
        index={1}
        label={t("Admin.Inventory.lowStock")}
        value={lowStock}
        tone={lowStock > 0 ? "text-warning" : "text-foreground"}
        hint={t("Admin.Inventory.lessThanTen")}
      />
      ))}
      {pick("healthy", (
      <StatTile size="lg" as={onFilter ? "span" : undefined}
        index={2}
        label={t("Admin.Inventory.healthyStock")}
        value={healthyStock}
        tone="text-foreground"
        hint={t("Admin.Inventory.tenPlusUnits")}
      />
      ))}
      {pick("deficit", (
      <StatTile size="lg" as={onFilter ? "span" : undefined}
        index={3}
        label={t("Admin.Inventory.promisesExceed")}
        value={deficitCount}
        tone={deficitCount > 0 ? "text-destructive" : "text-foreground"}
        hint={deficitCount > 0 ? t("Admin.Inventory.countBelowReservations") : t("Admin.Inventory.noDeficit")}
      />
      ))}
    </div>
  );
}
