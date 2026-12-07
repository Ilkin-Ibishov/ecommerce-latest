import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { ClipboardCheck, BookmarkCheck, Plus, AlertTriangle, RotateCcw } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { adminFetch } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { buildAdminListHref, parseAdminListParams } from "@/lib/hooks/useAdminList";
import { StockCell } from "@/components/admin/StockCell";
import { SearchInput } from "@/components/admin/SearchInput";
import { Pagination } from "@/components/admin/Pagination";
import { SortableHeader } from "@/components/admin/SortableHeader";
import { CategoryFilter } from "@/components/admin/CategoryFilter";
import { CSVExportButton } from "@/components/admin/CSVExportButton";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { CreateDepositModal } from "@/components/admin/CreateDepositModal";
import { getProxyUrl } from "@/lib/image-proxy";
import { useI18n } from "@/lib/i18n/context";
import { getTranslatedField } from "@/lib/utils";

type Filter = "all" | "out_of_stock" | "low_stock" | "healthy" | "deficit" | "not_selling";
type SortKey = "name" | "price" | "stock" | "reserved" | "available" | "value";
type SortDir = "asc" | "desc";

interface DeadStockVariant {
  variant_id: string;
  product_id: string;
  product_title: string;
  variant_sku: string;
  on_hand: number;
  days_since_last_sale: number | null;
  days_since_first_receipt: number | null;
  unit_cost?: number;
  capital_tied_up?: number;
}

interface InventoryProduct {
  id: string;
  slug: string;
  sku: string | null;
  price: number;
  stock: number;
  on_hand: number;
  variant_count: number;
  reserved_quantity: number;
  available_quantity: number | null;
  deficit_quantity: number;
  brand: string | null;
  title: string;
  allTitles: string;
  image: string | null;
  categoryIds: string[];
}

const INVENTORY_PAGE_SIZE = 25;

function SummaryCard({ label, value, color, sub }: {
  label: string; value: number; color: string; sub?: string;
}) {
  return (
    <div className="bg-card border border-border rounded-xl p-4 flex flex-col gap-1">
      <p className="text-xs text-muted-foreground uppercase tracking-wide">{label}</p>
      <p className={`text-2xl font-bold ${color}`}>{value}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

export default function AdminInventoryPage() {
  const { t, locale } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  const { isAdmin } = useAdminRole();
  const [location, navigate] = useLocation();
  const rawSearch = useSearch();
  const { page: urlPage, q: urlQ } = parseAdminListParams(rawSearch);
  const [products, setProducts] = useState<InventoryProduct[]>([]);
  const [categoryNameMap, setCategoryNameMap] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState(urlQ);
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [createDepositOpen, setCreateDepositOpen] = useState(false);

  // Stock Signals state (M4)
  const [deadStockVariants, setDeadStockVariants] = useState<DeadStockVariant[]>([]);
  const [deadStockLoading, setDeadStockLoading] = useState(false);
  const [notSellingDays, setNotSellingDays] = useState<number | null>(null);
  const [totalDeadCapital, setTotalDeadCapital] = useState<number | null>(null);
  const [lowStockProductIds, setLowStockProductIds] = useState<Set<string>>(new Set());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deadStockError, setDeadStockError] = useState<string | null>(null);

  // URL query sync
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const f = params.get("filter");
    if (f && ["all", "out_of_stock", "low_stock", "healthy", "deficit", "not_selling"].includes(f)) {
      setFilter(f as Filter);
    }
  }, [location]);

  // Fetch dead stock signals when not_selling filter is active
  useEffect(() => {
    if (filter !== "not_selling") return;
    let active = true;
    setDeadStockLoading(true);
    setDeadStockError(null);
    const query = notSellingDays !== null ? `?days=${notSellingDays}` : "";
    adminFetch(apiUrl(`/admin/inventory/signals/dead-stock${query}`))
      .then(async (res) => {
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          throw new Error(errBody.error || `Request failed (${res.status})`);
        }
        return res.json();
      })
      .then((data) => {
        if (!active) return;
        setDeadStockVariants(data.variants ?? []);
        setTotalDeadCapital(typeof data.total_dead_capital === "number" ? data.total_dead_capital : null);
        if (notSellingDays === null && typeof data.days === "number") {
          setNotSellingDays(data.days);
        }
      })
      .catch((err) => {
        if (active) {
          setDeadStockVariants([]);
          setDeadStockError(err instanceof Error ? err.message : tRef.current("Admin.Common.networkError"));
        }
      })
      .finally(() => {
        if (active) setDeadStockLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filter, notSellingDays]);

  const loadData = async () => {
    setLoadError(null);
    setLoading(true);

    try {
      const supabase = createClient();
      const prods: any[] = [];
      let prodOffset = 0;
      for (;;) {
        const query: any = supabase
          .from("products")
          .select("id, slug, sku, price, brand, product_translations(lang_code, title), product_images(url, sort_order), product_categories(category_id)")
          .order("id", { ascending: true });
        const { data: chunk, error: prodsError } =
          typeof query.range === "function"
            ? await query.range(prodOffset, prodOffset + 999)
            : await query;

        if (prodsError) {
          setLoadError(prodsError.message || t("Admin.Common.networkError"));
          setLoading(false);
          return;
        }
        const rows = chunk ?? [];
        prods.push(...rows);
        if (typeof query.range !== "function" || rows.length < 1000) break;
        prodOffset += 1000;
      }

      const availRes = await adminFetch(apiUrl("/admin/inventory/availability"));
      if (!availRes.ok) {
        const errBody = await availRes.json().catch(() => ({}));
        setLoadError(errBody.error || t("Admin.Common.networkError"));
        setLoading(false);
        return;
      }
      const availData = await availRes.json();
      const availRows: Array<{
        product_id: string;
        on_hand: number;
        reserved_quantity: number;
        available_quantity: number | null;
        deficit_quantity: number;
      }> = availData.rows ?? [];

      const lowRes = await adminFetch(apiUrl("/admin/inventory/signals/low-stock"));
      if (!lowRes.ok) {
        const errBody = await lowRes.json().catch(() => ({}));
        setLoadError(errBody.error || t("Admin.Common.networkError"));
        setLoading(false);
        return;
      }
      const lowData = await lowRes.json();
      setLowStockProductIds(
        new Set(
          (lowData.variants ?? [])
            .filter((v: { product_id?: string; status?: string }) => v.status !== "out" && typeof v.product_id === "string")
            .map((v: { product_id: string }) => v.product_id),
        ),
      );

      const catMap = new Map<string, string>();
      try {
        const { data: cats } = await supabase
          .from("categories")
          .select("id, slug, category_translations(lang_code, title)")
          .order("id");
        if (Array.isArray(cats)) {
          for (const cat of cats as Array<{ id: string; slug?: string; category_translations?: Array<Record<string, unknown>> }>) {
            catMap.set(cat.id, getTranslatedField(cat.category_translations, locale, "title", cat.slug ?? cat.id));
          }
        }
      } catch {
        // Non-blocking fallback when category metadata is unavailable
      }
      setCategoryNameMap(catMap);

      const availMap = new Map<string, { on_hand: number; variant_count: number; reserved_quantity: number; available_quantity: number | null; deficit_quantity: number }>();
      for (const row of availRows) {
        const cur = availMap.get(row.product_id) ?? { on_hand: 0, variant_count: 0, reserved_quantity: 0, available_quantity: 0, deficit_quantity: 0 };
        cur.on_hand += Number(row.on_hand ?? 0);
        cur.variant_count += 1;
        cur.reserved_quantity += Number(row.reserved_quantity ?? 0);
        if (row.available_quantity === null || cur.available_quantity === null) {
          cur.available_quantity = null;
        } else {
          cur.available_quantity += Number(row.available_quantity ?? 0);
        }
        cur.deficit_quantity += Number(row.deficit_quantity ?? 0);
        availMap.set(row.product_id, cur);
      }

      const mapped: InventoryProduct[] = (prods ?? []).map((p) => {
        const av = availMap.get(p.id);
        const onHand = av ? av.on_hand : 0;
        const variantCount = av ? av.variant_count : 0;
        const reserved = av ? av.reserved_quantity : 0;
        const available = av ? av.available_quantity : 0;
        const deficit = av ? av.deficit_quantity : 0;

        return {
          id: p.id,
          slug: p.slug,
          sku: p.sku ?? null,
          price: Number(p.price),
          stock: onHand,
          on_hand: onHand,
          variant_count: variantCount,
          reserved_quantity: reserved,
          available_quantity: available,
          deficit_quantity: deficit,
          brand: p.brand ?? null,
          title: getTranslatedField(p.product_translations, locale, "title", t("Admin.Inventory.unknownProduct")),
          allTitles: (p.product_translations ?? []).map((tr: { title?: string }) => (tr.title ?? "").toLowerCase()).join(" "),
          image: [...(p.product_images ?? [])].sort((a, b) => a.sort_order - b.sort_order)[0]?.url ?? null,
          categoryIds: (p.product_categories ?? []).map((pc: { category_id: string }) => pc.category_id),
        };
      });

      setProducts(mapped);
      setLoading(false);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t("Admin.Common.networkError"));
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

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
      {loading ? (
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
      )}

      {/* Filter tabs */}
      <div className="flex gap-2 flex-wrap items-center">
        {FILTERS.map(({ key, label }) => (
          <button
            key={key}
            onClick={() => setFilter(key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              filter === key
                ? "bg-primary text-primary-foreground"
                : "bg-muted/50 text-muted-foreground hover:bg-muted"
            }`}
          >
            {label}
            {!loading && (
              <span className="ml-1.5 opacity-70">
                ({key === "all" ? products.length
                  : key === "out_of_stock" ? outOfStock
                  : key === "low_stock" ? lowStock
                  : key === "not_selling" ? deadProductIds.size
                  : key === "deficit" ? deficitCount
                  : healthyStock})
              </span>
            )}
          </button>
        ))}

        {filter === "not_selling" && (
          <div className="flex items-center gap-1.5 bg-muted/40 p-1 rounded-lg border border-border/50 ml-auto">
            <span className="text-xs text-muted-foreground px-1">{t("Admin.Inventory.windowDays")}</span>
            {[30, 60, 90, 180].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setNotSellingDays(d)}
                className={`px-2 py-0.5 text-xs font-semibold rounded transition ${
                  notSellingDays === d
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t(`Admin.Inventory.days${d}`)}
              </button>
            ))}
            {deadStockLoading && <span className="text-[11px] text-muted-foreground animate-pulse ml-1">{t("Common.loading")}</span>}
          </div>
        )}
      </div>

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
      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="admin-cards w-full md:min-w-[850px] text-sm">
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
                <tr
                  key={p.id}
                  className={`border-b border-border/50 hover:bg-muted/20 transition ${
                    isOutOfStockProduct(p)
                      ? "bg-red-500/5"
                      : isLowStockProduct(p)
                      ? "bg-orange-500/5"
                      : ""
                  }`}
                >
                  <td data-label={t("Admin.Inventory.colProduct")} className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-lg bg-muted overflow-hidden shrink-0">
                        {p.image
                          ? <img src={getProxyUrl(p.image, "thumbnail")} alt={p.title} className="w-full h-full object-cover" onError={(e) => { (e.currentTarget as HTMLImageElement).src = p.image!; }} />
                          : <div className="w-full h-full bg-muted" />}
                      </div>
                      {isAdmin ? (
                        <Link
                          href={`/admin/products/${p.id}/edit`}
                          className="font-medium hover:text-primary transition line-clamp-1 max-w-[220px]"
                        >
                          {p.title}
                        </Link>
                      ) : (
                        <span className="font-medium line-clamp-1 max-w-[220px]">{p.title}</span>
                      )}
                    </div>
                  </td>
                  <td data-label={t("Admin.Inventory.colSku")} className="px-4 py-3 text-muted-foreground text-xs font-mono">{p.sku ?? "—"}</td>
                  <td data-label={t("Admin.Inventory.colBrand")} className="px-4 py-3 text-muted-foreground text-xs">{p.brand ?? "—"}</td>
                  <td data-label={t("Admin.Inventory.colPrice")} className="px-4 py-3 text-right">{p.price.toFixed(2)} AZN</td>
                  <td data-label={t("Admin.Inventory.colOnHand")} className="px-4 py-3 text-right">
                    <StockCell
                      productId={p.id}
                      initialStock={p.on_hand}
                      variantCount={p.variant_count}
                      readOnly={!isAdmin}
                      onSaved={(id, newOnHand) =>
                        setProducts((prev) => prev.map((x) => x.id === id ? {
                          ...x,
                          on_hand: newOnHand,
                          stock: newOnHand,
                          available_quantity: Math.max(0, newOnHand - x.reserved_quantity),
                          deficit_quantity: Math.max(0, x.reserved_quantity - newOnHand),
                        } : x))
                      }
                    />
                  </td>
                  <td data-label={t("Admin.Inventory.colReserved")} className="px-4 py-3 text-right font-mono text-muted-foreground">
                    {p.reserved_quantity}
                  </td>
                  <td data-label={t("Admin.Inventory.colAvailable")} className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <span className={`font-semibold ${p.available_quantity === 0 ? "text-red-500" : ""}`}>
                        {p.available_quantity === null ? "—" : p.available_quantity}
                      </span>
                      {p.deficit_quantity > 0 && (
                        <span
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-destructive/15 text-destructive"
                          title={t("Admin.Inventory.deficitWarning").replace("{count}", String(p.deficit_quantity))}
                        >
                          <AlertTriangle size={10} /> {t("Admin.Inventory.deficitBadge").replace("{count}", String(p.deficit_quantity))}
                        </span>
                      )}
                    </div>
                  </td>
                  {isAdmin && (
                    <td data-label={filter === "not_selling" ? t("Admin.Inventory.capitalTiedUp") : t("Admin.Inventory.colValue")} className="px-4 py-3 text-right text-muted-foreground">
                      {filter === "not_selling" && deadInfoMap.get(p.id)?.capital_tied_up !== undefined
                        ? `${deadInfoMap.get(p.id)!.capital_tied_up!.toFixed(2)} AZN`
                        : `${(p.price * p.on_hand).toFixed(2)} AZN`}
                    </td>
                  )}
                </tr>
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
