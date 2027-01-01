import { useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { buildAdminListHref, parseAdminListParams } from "@/lib/hooks/useAdminList";
import { SearchInput } from "@/components/admin/SearchInput";
import { Pagination } from "@/components/admin/Pagination";
import { CategoryFilter } from "@/components/admin/CategoryFilter";
import { CSVExportButton } from "@/components/admin/CSVExportButton";
import { CreateDepositModal } from "@/components/admin/CreateDepositModal";
import { useI18n } from "@/lib/i18n/context";
import { Notice } from "@/components/ui/notice";
import { FilterTabs } from "./inventory/FilterTabs";
import { InventoryHeader } from "./inventory/InventoryHeader";
import { InventorySummary } from "./inventory/InventorySummary";
import { usePhoneLayout } from "@/lib/hooks/usePhoneLayout";
import { InventoryTable } from "./inventory/InventoryTable";
import { useDeadStock } from "./inventory/useDeadStock";
import { useInventoryData } from "./inventory/useInventoryData";
import { INVENTORY_PAGE_SIZE } from "./inventory/types";
import type { DeadStockVariant, Filter, InventoryProduct, SortDir, SortKey } from "./inventory/types";

import { dButtonVariants } from "@/components/ui/button";
const VALID_FILTERS: ReadonlyArray<Filter> = [
  "all",
  "out_of_stock",
  "low_stock",
  "healthy",
  "deficit",
  "not_selling",
];

const TILE_FILTERS: ReadonlySet<Filter> = new Set<Filter>(["out_of_stock", "low_stock", "healthy", "deficit"]);

function parseInventoryFilter(rawSearch: string): Filter | null {
  const f = new URLSearchParams(rawSearch).get("filter");
  return f && (VALID_FILTERS as readonly string[]).includes(f) ? (f as Filter) : null;
}

function buildFilterHref(rawSearch: string, next: Filter): string {
  const baseHref = buildAdminListHref("/admin/inventory", rawSearch, { page: 1 });
  const [path, qs = ""] = baseHref.split("?");
  const params = new URLSearchParams(qs);
  if (next === "all") params.delete("filter");
  else params.set("filter", next);
  const nextQs = params.toString();
  return `${path}${nextQs ? `?${nextQs}` : ""}`;
}

export default function AdminInventoryPage() {
  const { t, locale } = useI18n();
  const { can, allows } = useAdminRole();
  // #541: stock value is cost (money.view); same keys as GET /admin/inventory/signals and the stock routes.
  const seesValue = can("money.view");
  const [, navigate] = useLocation();
  const rawSearch = useSearch();
  const { page: urlPage, q: urlQ } = parseAdminListParams(rawSearch);
  const urlFilter = parseInventoryFilter(rawSearch);
  const [filter, setFilter] = useState<Filter>(() => urlFilter ?? "all");
  const prevUrlFilterRef = useRef<Filter | null>(urlFilter);
  const [search, setSearch] = useState(urlQ);
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [createDepositOpen, setCreateDepositOpen] = useState(false);

  // Sync URL ?filter= changes (including memoryLocation / same-path search changes).
  useEffect(() => {
    if (urlFilter !== prevUrlFilterRef.current) {
      prevUrlFilterRef.current = urlFilter;
      setFilter(urlFilter ?? "all");
    }
  }, [urlFilter]);

  const handleFilterChange = (next: Filter) => {
    setFilter(next);
    navigate(buildFilterHref(rawSearch, next), { replace: true });
  };

  // Stock Signals state (M4)
  const {
    deadStockVariants, deadStockLoading, notSellingDays, setNotSellingDays,
    totalDeadCapital, deadStockError,
  } = useDeadStock(filter, t);

  const {
    products, setProducts, categoryNameMap, loading, loadError, lowStockProductIds, loadData,
  } = useInventoryData(t, locale);

  const deadProductIds = new Set(deadStockVariants.map((d) => d.product_id));
  const deadInfoMap = new Map<string, DeadStockVariant>();
  for (const d of deadStockVariants) {
    if (!deadInfoMap.has(d.product_id)) deadInfoMap.set(d.product_id, d);
  }

  // Disjoint stock classification aligned with backend low-stock threshold signals (CAT-023)
  const isOutOfStockProduct = (p: InventoryProduct) => p.available_quantity !== null && p.available_quantity === 0;
  const isLowStockProduct = (p: InventoryProduct) => p.available_quantity !== null && p.available_quantity > 0 && lowStockProductIds.has(p.id);
  const isHealthyStockProduct = (p: InventoryProduct) => !isOutOfStockProduct(p) && !isLowStockProduct(p);

  // Derived stats
  const outOfStock = products.filter(isOutOfStockProduct).length;
  const lowStock = products.filter(isLowStockProduct).length;
  const healthyStock = products.filter(isHealthyStockProduct).length;
  const deficitCount = products.filter((p) => p.deficit_quantity > 0).length;
  const totalValue = products.reduce((sum, p) => sum + p.retailValue, 0);

  // Client-side filtering pipeline: stock filter → search → category
  const filteredProducts = products
    .filter((p) => {
      if (filter === "out_of_stock") return isOutOfStockProduct(p);
      if (filter === "low_stock") return isLowStockProduct(p);
      if (filter === "not_selling") return deadProductIds.has(p.id);
      if (filter === "healthy") return isHealthyStockProduct(p);
      if (filter === "deficit") return p.deficit_quantity > 0;
      return true;
    })
    .filter((p) => {
      if (!search) return true;
      const q = search.toLowerCase();
      return (
        p.title.toLowerCase().includes(q) ||
        p.allTitles.includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        (p.sku?.toLowerCase().includes(q) ?? false) ||
        (p.brand?.toLowerCase().includes(q) ?? false)
      );
    })
    .filter((p) => {
      if (!categoryFilter) return true;
      return p.categoryIds.includes(categoryFilter);
    });

  // Client-side sorting
  const sortedProducts = sortKey
    ? [...filteredProducts].sort((a, b) => {
        let cmp = 0;
        switch (sortKey) {
          case "name":
            cmp = a.title.localeCompare(b.title);
            break;
          case "price":
            cmp = a.price - b.price;
            break;
          case "stock":
            cmp = a.on_hand - b.on_hand;
            break;
          case "reserved":
            cmp = a.reserved_quantity - b.reserved_quantity;
            break;
          case "available": {
            const aVal = a.available_quantity ?? Infinity;
            const bVal = b.available_quantity ?? Infinity;
            cmp = aVal - bVal;
            break;
          }
          case "value":
            cmp = a.retailValue - b.retailValue;
            break;
        }
        return sortDir === "asc" ? cmp : -cmp;
      })
    : filteredProducts;

  const handleSort = (key: string, dir: "asc" | "desc") => {
    setSortKey(key as SortKey);
    setSortDir(dir);
  };

  // #943 A2: on a phone the figures above are the filters, so the chip row keeps only All and Not selling.
  const phone = usePhoneLayout();
  const FILTERS: { key: Filter; label: string }[] = [
    { key: "all", label: t("Admin.Inventory.filterAll") },
    { key: "out_of_stock", label: t("Admin.Inventory.filterOutOfStock") },
    { key: "low_stock", label: t("Admin.Inventory.filterLowStock") },
    { key: "not_selling", label: t("Admin.Inventory.filterNotSelling") },
    { key: "healthy", label: t("Admin.Inventory.filterHealthy") },
    ...(deficitCount > 0 ? [{ key: "deficit" as Filter, label: t("Admin.Inventory.deficitFilter").replace("{count}", String(deficitCount)) }] : []),
  ];

  // CSV columns configuration
  const csvColumns: { key: keyof InventoryProduct | ((row: InventoryProduct) => string | number); header: string }[] = [
    { key: "title", header: t("Admin.Inventory.colProduct") },
    { key: "sku", header: t("Admin.Inventory.colSku") },
    { key: "brand", header: t("Admin.Inventory.colBrand") },
    { key: (row) => row.categoryIds.length > 0 ? row.categoryIds.map((id) => categoryNameMap.get(id) ?? id).join("; ") : "", header: t("Admin.Categories.title") },
    { key: (row) => row.price.toFixed(2), header: t("Admin.Inventory.colPrice") + " (AZN)" },
    { key: "on_hand", header: t("Admin.Inventory.colOnHand") },
    { key: "reserved_quantity", header: t("Admin.Inventory.colReserved") },
    { key: "available_quantity", header: t("Admin.Inventory.colAvailable") },
    { key: "deficit_quantity", header: t("Admin.Inventory.colDeficit") },
    { key: (row) => row.retailValue.toFixed(2), header: t("Admin.Inventory.colValue") + " (AZN)" },
  ];

  const effectiveCsvColumns = seesValue
    ? csvColumns
    : csvColumns.filter((c) => c.header !== t("Admin.Inventory.colValue") + " (AZN)");

  return (
    <div className="space-y-6">
      <InventoryHeader
        seesValue={seesValue}
        canReorder={can("stock.adjust")}
        canSeeHolds={allows("orders.view|counter.view")}
        canHold={allows("orders.manage|counter.manage")}
        showTotals={!loading && !loadError}
        productCount={products.length}
        totalValue={totalValue}
        onNewDeposit={() => setCreateDepositOpen(true)}
      />

      {loadError ? (
        <Notice tone="danger"
          action={
            <button type="button" onClick={loadData} className={dButtonVariants({ variant: "outline" })}>
              {t("Admin.Common.retry")}
            </button>
          }
        >
          {loadError}
        </Notice>
      ) : (
        <>
          {/* Summary cards */}
      <InventorySummary
        loading={loading}
        outOfStock={outOfStock}
        lowStock={lowStock}
        healthyStock={healthyStock}
        deficitCount={deficitCount}
        filter={filter}
        onFilter={phone ? handleFilterChange : undefined}
      />

      {/* Filter tabs */}
      <FilterTabs
        filters={phone ? FILTERS.filter((f) => !TILE_FILTERS.has(f.key)) : FILTERS}
        filter={filter}
        setFilter={handleFilterChange}
        loading={loading}
        counts={{
          all: products.length,
          out_of_stock: outOfStock,
          low_stock: lowStock,
          not_selling: deadProductIds.size,
          deficit: deficitCount,
          healthy: healthyStock,
        }}
        notSellingDays={notSellingDays}
        setNotSellingDays={setNotSellingDays}
        deadStockLoading={deadStockLoading}
      />

      {/* Toolbar: Search, Category Filter, CSV Export */}
      {filter === "not_selling" && deadStockError && (
        <Notice tone="danger">{deadStockError}</Notice>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput
          placeholder={t("Admin.Inventory.searchPlaceholder")}
          value={search}
          onChange={(next) => {
            setSearch(next);
            navigate(buildAdminListHref("/admin/inventory", rawSearch, { q: next, page: 1 }), { replace: true });
          }}
        />
        <CategoryFilter
          value={categoryFilter}
          onFilter={setCategoryFilter}
          categories={Array.from(categoryNameMap.entries())
            .map(([id, title]) => ({ id, title }))
            .sort((a, b) => a.title.localeCompare(b.title))}
        />
        <div className="ml-auto">
          <CSVExportButton
            data={sortedProducts}
            columns={effectiveCsvColumns}
            filename="inventory-export"
          />
        </div>
      </div>

      {!loading && (search.trim() || categoryFilter || filter !== "all") && (
        <p className="text-sm text-muted-foreground" role="status">
          {t("Admin.Inventory.resultsFound").replace("{count}", String(sortedProducts.length))}
        </p>
      )}

      {/* Table */}
      <InventoryTable
        loading={loading}
        seesValue={seesValue}
        canSetStock={can("stock.adjust")}
        canOpenProduct={can("products.view")}
        filter={filter}
        search={search}
        categoryFilter={categoryFilter}
        urlPage={urlPage}
        sortKey={sortKey}
        sortDir={sortDir}
        onSort={handleSort}
        sortedProducts={sortedProducts}
        deadInfoMap={deadInfoMap}
        totalDeadCapital={totalDeadCapital}
        isOutOfStockProduct={isOutOfStockProduct}
        isLowStockProduct={isLowStockProduct}
        setProducts={setProducts}
      />
      </>
      )}

      <Pagination
        page={urlPage}
        totalPages={Math.ceil(sortedProducts.length / INVENTORY_PAGE_SIZE)}
        buildHref={(p) => buildAdminListHref("/admin/inventory", rawSearch, { page: p })}
      />

      <CreateDepositModal
        open={createDepositOpen}
        onClose={() => setCreateDepositOpen(false)}
        onCreated={loadData}
      />
    </div>
  );
}
