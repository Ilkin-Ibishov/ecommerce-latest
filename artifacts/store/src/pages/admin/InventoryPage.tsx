import { useEffect, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { ClipboardCheck, BookmarkCheck, Plus, RotateCcw } from "lucide-react";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { buildAdminListHref, parseAdminListParams } from "@/lib/hooks/useAdminList";
import { SearchInput } from "@/components/admin/SearchInput";
import { Pagination } from "@/components/admin/Pagination";
import { CategoryFilter } from "@/components/admin/CategoryFilter";
import { CSVExportButton } from "@/components/admin/CSVExportButton";
import { CreateDepositModal } from "@/components/admin/CreateDepositModal";
import { useI18n } from "@/lib/i18n/context";
import { FilterTabs } from "./inventory/FilterTabs";
import { InventorySummary } from "./inventory/InventorySummary";
import { InventoryTable } from "./inventory/InventoryTable";
import { useDeadStock } from "./inventory/useDeadStock";
import { useInventoryData } from "./inventory/useInventoryData";
import { INVENTORY_PAGE_SIZE } from "./inventory/types";
import type { DeadStockVariant, Filter, InventoryProduct, SortDir, SortKey } from "./inventory/types";

export default function AdminInventoryPage() {
  const { t, locale } = useI18n();
  const { isAdmin } = useAdminRole();
  const [location, navigate] = useLocation();
  const rawSearch = useSearch();
  const { page: urlPage, q: urlQ } = parseAdminListParams(rawSearch);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState(urlQ);
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [createDepositOpen, setCreateDepositOpen] = useState(false);

  // URL query sync
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const f = params.get("filter");
    if (f && ["all", "out_of_stock", "low_stock", "healthy", "deficit", "not_selling"].includes(f)) {
      setFilter(f as Filter);
    }
  }, [location]);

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
  const totalValue = products.reduce((sum, p) => sum + p.price * p.on_hand, 0);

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
            cmp = (a.price * a.on_hand) - (b.price * b.on_hand);
            break;
        }
        return sortDir === "asc" ? cmp : -cmp;
      })
    : filteredProducts;

  const handleSort = (key: string, dir: "asc" | "desc") => {
    setSortKey(key as SortKey);
    setSortDir(dir);
  };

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
    { key: (row) => (row.price * row.on_hand).toFixed(2), header: t("Admin.Inventory.colValue") + " (AZN)" },
  ];

  const effectiveCsvColumns = isAdmin
    ? csvColumns
    : csvColumns.filter((c) => c.header !== t("Admin.Inventory.colValue") + " (AZN)");

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-2xl font-bold">{t("Admin.Inventory.title")}</h1>
        <div className="flex items-center gap-2 flex-wrap">
          {isAdmin && (
            <Link
              href="/admin/inventory/reorder"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-input bg-card hover:bg-muted text-xs font-semibold text-foreground transition"
            >
              <RotateCcw size={14} className="text-primary" />
              {t("Admin.Inventory.viewReorder")}
            </Link>
          )}
          <Link
            href="/admin/reservations"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-input bg-card hover:bg-muted text-xs font-semibold text-foreground transition"
          >
            <BookmarkCheck size={15} className="text-primary" />
            {t("Admin.Inventory.depositsHolds")}
          </Link>
          <button
            onClick={() => setCreateDepositOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-semibold transition shadow-sm"
          >
            <Plus size={14} /> {t("Admin.Inventory.newDeposit")}
          </button>
          <Link
            href="/admin/stocktakes"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-input bg-card hover:bg-muted text-xs font-semibold text-foreground transition"
          >
            <ClipboardCheck size={15} className="text-primary" />
            {t("Admin.Inventory.physicalStocktake")}
          </Link>
          {!loading && !loadError && isAdmin && (
            <p className="text-sm text-muted-foreground ml-2">
              {t("Admin.Inventory.totalValue")} <span className="font-semibold text-foreground">{totalValue.toFixed(2)} AZN</span>
            </p>
          )}
        </div>
      </div>

      {loadError ? (
        <div role="alert" className="bg-destructive/10 border border-destructive/20 rounded-xl p-6 flex items-center justify-between gap-4">
          <p className="text-sm font-medium text-destructive">{loadError}</p>
          <button
            type="button"
            onClick={loadData}
            className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition shadow-sm"
          >
            {t("Admin.Common.retry")}
          </button>
        </div>
      ) : (
        <>
          {/* Summary cards */}
      <InventorySummary
        loading={loading}
        outOfStock={outOfStock}
        lowStock={lowStock}
        healthyStock={healthyStock}
        deficitCount={deficitCount}
      />

      {/* Filter tabs */}
      <FilterTabs
        filters={FILTERS}
        filter={filter}
        setFilter={setFilter}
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
        <div role="alert" className="bg-destructive/10 border border-destructive/20 rounded-xl px-4 py-3 text-sm text-destructive">
          {deadStockError}
        </div>
      )}
      <div className="flex items-center gap-3 flex-wrap">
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
        />
        <div className="ml-auto">
          <CSVExportButton
            data={sortedProducts}
            columns={effectiveCsvColumns}
            filename="inventory-export"
          />
        </div>
      </div>

      {/* Table */}
      <InventoryTable
        loading={loading}
        isAdmin={isAdmin}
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
