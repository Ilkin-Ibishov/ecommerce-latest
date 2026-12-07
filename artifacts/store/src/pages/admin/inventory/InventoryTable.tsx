import type { Dispatch, SetStateAction } from "react";
import { SortableHeader } from "@/components/admin/SortableHeader";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { useI18n } from "@/lib/i18n/context";
import { InventoryRow } from "./InventoryRow";
import { INVENTORY_PAGE_SIZE } from "./types";
import type { DeadStockVariant, Filter, InventoryProduct, SortDir, SortKey } from "./types";

interface Props {
  loading: boolean;
  isAdmin: boolean;
  filter: Filter;
  search: string;
  categoryFilter: string | null;
  urlPage: number;
  sortKey: SortKey | null;
  sortDir: SortDir;
  onSort: (key: string, dir: "asc" | "desc") => void;
  sortedProducts: InventoryProduct[];
  deadInfoMap: Map<string, DeadStockVariant>;
  totalDeadCapital: number | null;
  isOutOfStockProduct: (p: InventoryProduct) => boolean;
  isLowStockProduct: (p: InventoryProduct) => boolean;
  setProducts: Dispatch<SetStateAction<InventoryProduct[]>>;
}

export function InventoryTable({
  loading, isAdmin, filter, search, categoryFilter, urlPage, sortKey, sortDir, onSort,
  sortedProducts, deadInfoMap, totalDeadCapital, isOutOfStockProduct, isLowStockProduct, setProducts,
}: Props) {
  const { t } = useI18n();
  const handleSort = onSort;
  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      <div className="admin-scroll-x overflow-x-auto">
        <table className="w-full min-w-[850px] text-sm">
          <thead>
            <tr className="border-b border-border text-muted-foreground text-xs">
              <SortableHeader
                label={t("Admin.Inventory.colProduct")}
                sortKey="name"
                currentSort={sortKey}
                currentDir={sortDir}
                onSort={handleSort}
                className="text-left"
              />
              <th className="text-left px-4 py-3 font-medium">{t("Admin.Inventory.colSku")}</th>
              <th className="text-left px-4 py-3 font-medium">{t("Admin.Inventory.colBrand")}</th>
              <SortableHeader
                label={t("Admin.Inventory.colPrice")}
                sortKey="price"
                currentSort={sortKey}
                currentDir={sortDir}
                onSort={handleSort}
                className="text-right"
              />
              <SortableHeader
                label={t("Admin.Inventory.colOnHand")}
                sortKey="stock"
                currentSort={sortKey}
                currentDir={sortDir}
                onSort={handleSort}
                className="text-right"
              />
              <SortableHeader
                label={t("Admin.Inventory.colReserved")}
                sortKey="reserved"
                currentSort={sortKey}
                currentDir={sortDir}
                onSort={handleSort}
                className="text-right"
              />
              <SortableHeader
                label={t("Admin.Inventory.colAvailable")}
                sortKey="available"
                currentSort={sortKey}
                currentDir={sortDir}
                onSort={handleSort}
                className="text-right"
              />
              {isAdmin && (
                <SortableHeader
                  label={filter === "not_selling" ? t("Admin.Inventory.capitalTiedUp") : t("Admin.Inventory.colValue")}
                  sortKey="value"
                  currentSort={sortKey}
                  currentDir={sortDir}
                  onSort={handleSort}
                  className="text-right"
                />
              )}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              [...Array(8)].map((_, i) => (
                <tr key={i} className="border-b border-border/50">
                  <td className="px-4 py-3"><div className="h-4 bg-muted animate-pulse rounded w-48" /></td>
                  <td className="px-4 py-3"><div className="h-4 bg-muted animate-pulse rounded w-16" /></td>
                  <td className="px-4 py-3"><div className="h-4 bg-muted animate-pulse rounded w-16" /></td>
                  <td className="px-4 py-3 text-right"><div className="h-4 bg-muted animate-pulse rounded w-16 ml-auto" /></td>
                  <td className="px-4 py-3 text-right"><div className="h-4 bg-muted animate-pulse rounded w-12 ml-auto" /></td>
                  <td className="px-4 py-3 text-right"><div className="h-4 bg-muted animate-pulse rounded w-12 ml-auto" /></td>
                  <td className="px-4 py-3 text-right"><div className="h-4 bg-muted animate-pulse rounded w-12 ml-auto" /></td>
                  {isAdmin && <td className="px-4 py-3 text-right"><div className="h-4 bg-muted animate-pulse rounded w-16 ml-auto" /></td>}
                </tr>
              ))
            ) : sortedProducts.length === 0 ? (
              <TableEmptyState colSpan={isAdmin ? 8 : 7} message={t("Admin.Common.noResults")} />
            ) : sortedProducts
              .slice((urlPage - 1) * INVENTORY_PAGE_SIZE, urlPage * INVENTORY_PAGE_SIZE)
              .map((p) => (
              <InventoryRow
                key={p.id}
                p={p}
                isAdmin={isAdmin}
                filter={filter}
                isOutOfStock={isOutOfStockProduct(p)}
                isLowStock={isLowStockProduct(p)}
                deadInfo={deadInfoMap.get(p.id)}
                onStockSaved={(id, newOnHand) =>
                  setProducts((prev) => prev.map((x) => x.id === id ? {
                    ...x,
                    on_hand: newOnHand,
                    stock: newOnHand,
                    available_quantity: Math.max(0, newOnHand - x.reserved_quantity),
                    deficit_quantity: Math.max(0, x.reserved_quantity - newOnHand),
                  } : x))
                }
              />
            ))}
          </tbody>
          {!loading && sortedProducts.length > 0 && isAdmin && (
            <tfoot>
              <tr className="border-t-2 border-border bg-muted/20">
                <td colSpan={7} className="px-4 py-3 font-semibold text-right text-sm">
                  {filter === "not_selling" && totalDeadCapital !== null
                    ? t("Admin.Inventory.totalCapitalTiedUp")
                    : filter === "all" && !search && !categoryFilter ? t("Admin.Inventory.totalInventoryValue") : t("Admin.Inventory.subtotalFiltered")}
                </td>
                <td className="px-4 py-3 text-right font-bold text-primary">
                  {filter === "not_selling" && totalDeadCapital !== null
                    ? `${totalDeadCapital.toFixed(2)} AZN`
                    : `${sortedProducts.reduce((sum, p) => sum + p.price * p.on_hand, 0).toFixed(2)} AZN`}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
