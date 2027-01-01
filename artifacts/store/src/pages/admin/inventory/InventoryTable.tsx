import type { Dispatch, SetStateAction } from "react";
import { SortableHeader } from "@/components/admin/SortableHeader";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { InventoryRow } from "./InventoryRow";
import { inventoryMobileRow } from "./inventory-mobile-row";
import { MobileRows } from "@/components/admin/MobileRows";
import { usePhoneLayout } from "@/lib/hooks/usePhoneLayout";
import { formatAzn as formatMoney } from "@/lib/format-money";
import { INVENTORY_PAGE_SIZE } from "./types";
import type { DeadStockVariant, Filter, InventoryProduct, SortDir, SortKey } from "./types";

import { D_TABLE, D_TABLE_WRAP, D_TD, D_THEAD } from "@/lib/design/d-classes";
import { Skeleton } from "@/components/ui/skeleton";
interface Props {
  loading: boolean;
  /** #541: value columns are cost (money.view). */
  seesValue: boolean;
  /** Quick stock set (PATCH /admin/products/:id/stock): stock.adjust. */
  canSetStock: boolean;
  /** The product form (GET /admin/products): products.view. */
  canOpenProduct: boolean;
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

/** Plain D list of stock: product (code · brand under the name), price, shelf, set aside, can sell, value. */
export function InventoryTable({
  loading, seesValue, canSetStock, canOpenProduct, filter, search, categoryFilter, urlPage, sortKey, sortDir, onSort,
  sortedProducts, deadInfoMap, totalDeadCapital, isOutOfStockProduct, isLowStockProduct, setProducts,
}: Props) {
  const { t } = useI18n();
  const cols = seesValue ? 6 : 5;
  const phone = usePhoneLayout();
  const head = (label: string, key: SortKey, align: "left" | "right" = "right", extra?: string) => (
    <SortableHeader
      label={label}
      sortKey={key}
      currentSort={sortKey}
      currentDir={sortDir}
      onSort={onSort}
      className={cn(align === "right" ? "text-right" : "text-left", "text-xs", extra)}
    />
  );

  const onStockSaved = (id: string, newOnHand: number) =>
    setProducts((prev) => prev.map((x) => x.id === id ? {
      ...x,
      on_hand: newOnHand,
      stock: newOnHand,
      retailValue: x.variant_count <= 1 ? newOnHand * x.price : x.retailValue,
      available_quantity: Math.max(0, newOnHand - x.reserved_quantity),
      deficit_quantity: Math.max(0, x.reserved_quantity - newOnHand),
    } : x));
  const pageRows = sortedProducts.slice((urlPage - 1) * INVENTORY_PAGE_SIZE, urlPage * INVENTORY_PAGE_SIZE);
  const showTotal = !loading && sortedProducts.length > 0 && seesValue;
  const totalLabel = filter === "not_selling" && totalDeadCapital !== null
    ? t("Admin.Inventory.totalCapitalTiedUp")
    : filter === "all" && !search && !categoryFilter ? t("Admin.Inventory.totalInventoryValue") : t("Admin.Inventory.subtotalFiltered");
  const totalValue = filter === "not_selling" && totalDeadCapital !== null
    ? formatMoney(totalDeadCapital)
    : formatMoney(sortedProducts.reduce((sum, p) => sum + p.retailValue, 0));

  if (phone && !loading && pageRows.length > 0) {
    return (
      <div>
        <MobileRows
          rows={pageRows}
          getRowKey={(p) => p.id}
          render={inventoryMobileRow({ t, canSetStock, canOpenProduct, isOutOfStock: isOutOfStockProduct, isLowStock: isLowStockProduct, onStockSaved })}
        />
        {showTotal && (
          <p className="flex items-baseline justify-between border-t border-border py-3 text-sm text-muted-foreground">
            {totalLabel}<span className="text-base font-semibold tabular-nums text-foreground">{totalValue}</span>
          </p>
        )}
      </div>
    );
  }

  return (
    <div className={D_TABLE_WRAP}>
      <table className={cn("admin-cards md:min-w-[760px]", D_TABLE)}>
        <thead className={D_THEAD}>
          <tr>
            {head(t("Admin.Inventory.colProduct"), "name", "left")}
            {head(t("Admin.Inventory.colPrice"), "price")}
            {head(t("Admin.Inventory.colOnHand"), "stock")}
            {head(t("Admin.Inventory.colReserved"), "reserved", "right", "admin-col-secondary")}
            {head(t("Admin.Inventory.colAvailable"), "available")}
            {seesValue && head(filter === "not_selling" ? t("Admin.Inventory.capitalTiedUp") : t("Admin.Inventory.colValue"), "value")}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            [...Array(8)].map((_, i) => (
              <tr key={i} className="border-b border-border" aria-hidden="true">
                <td className={D_TD}>
                  <div className="flex items-center gap-3">
                    <Skeleton className="size-11 rounded-[10px]" />
                    <div className="space-y-2"><Skeleton className="h-3.5 w-44 rounded" /><Skeleton className="h-3 w-24 rounded" /></div>
                  </div>
                </td>
                {[...Array(cols - 1)].map((__, j) => (
                  <td key={j} className={cn(D_TD, "max-md:hidden")}><Skeleton className="ml-auto h-4 w-14 rounded" /></td>
                ))}
              </tr>
            ))
          ) : sortedProducts.length === 0 ? (
            <TableEmptyState colSpan={cols} message={t("Admin.Common.noResults")} />
          ) : pageRows.map((p, i) => (
              <InventoryRow
                key={p.id}
                p={p}
                index={i}
                seesValue={seesValue}
                canSetStock={canSetStock}
                canOpenProduct={canOpenProduct}
                filter={filter}
                isOutOfStock={isOutOfStockProduct(p)}
                isLowStock={isLowStockProduct(p)}
                deadInfo={deadInfoMap.get(p.id)}
                onStockSaved={onStockSaved}
              />
            ))}
        </tbody>
        {showTotal && (
          <tfoot className="max-md:block">
            <tr className="max-md:flex max-md:items-baseline max-md:justify-between max-md:py-3">
              <td colSpan={cols - 1} className="px-3 py-4 text-right text-sm text-muted-foreground max-md:p-0 max-md:text-left">
                {totalLabel}
              </td>
              <td className="px-3 py-4 text-right text-base font-semibold tabular-nums text-foreground max-md:p-0">
                {totalValue}
              </td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
