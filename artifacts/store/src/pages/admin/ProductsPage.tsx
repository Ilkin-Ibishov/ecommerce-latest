import { useEffect, useState, useCallback } from "react";
import { Link, useSearch, useLocation } from "wouter";
import { Plus, Pencil, Trash2, Copy } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { StockCell } from "@/components/admin/StockCell";
import { getProxyUrl } from "@/lib/image-proxy";
import { SearchInput } from "@/components/admin/SearchInput";
import { SortableHeader } from "@/components/admin/SortableHeader";
import { CategoryFilter } from "@/components/admin/CategoryFilter";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { PriceCell } from "@/components/admin/PriceCell";
import { Pagination } from "@/components/admin/Pagination";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { BulkPriceModal } from "@/components/admin/BulkPriceModal";
import { BulkBar } from "@/components/admin/BulkBar";
import { getTranslatedField } from "@/lib/utils";

const PAGE_SIZE = 25;
type FlagFilter = "" | "featured" | "sale" | "deal" | "low_stock" | "out_of_stock";

// ── Main page ──────────────────────────────────────────────────────────────
export default function AdminProductsPage() {
  const { t, locale } = useI18n();
  const search = useSearch();
  const [, navigate] = useLocation();
  const params = new URLSearchParams(search);
  const page = Math.max(1, parseInt(params.get("page") ?? "1", 10));
  const searchQuery = params.get("q") ?? "";
  const flagFilter = (params.get("flag") ?? "") as FlagFilter;
  const sortField = params.get("sort") ?? "sort_order";
  const sortDir = (params.get("dir") ?? "asc") as "asc" | "desc";
  const categoryFilter = params.get("cat") ?? "";

  const [products, setProducts] = useState<any[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkPriceOpen, setBulkPriceOpen] = useState(false);

  // ConfirmDialog state (task 5.5)
  const [confirmState, setConfirmState] = useState<{ open: boolean; title: string; message: string; onConfirm: () => void }>({
    open: false, title: "", message: "", onConfirm: () => {},
  });

  // Update URL helper
  const updateUrl = useCallback((overrides: Record<string, string>) => {
    const p = new URLSearchParams();
    const current: Record<string, string> = {
      q: searchQuery,
      flag: flagFilter,
      sort: sortField,
      dir: sortDir,
      cat: categoryFilter,
      page: String(page),
    };
    const merged = { ...current, ...overrides };
    // Remove defaults/empty
    if (merged.page === "1") delete merged.page;
    if (!merged.q) delete merged.q;
    if (!merged.flag) delete merged.flag;
    if (merged.sort === "sort_order" && merged.dir === "asc") { delete merged.sort; delete merged.dir; }
    if (!merged.cat) delete merged.cat;
    Object.entries(merged).forEach(([k, v]) => { if (v) p.set(k, v); });
    const qs = p.toString();
    navigate(`/admin/products${qs ? `?${qs}` : ""}`, { replace: true });
  }, [searchQuery, flagFilter, sortField, sortDir, categoryFilter, page, navigate]);

  // Search change handler (from SearchInput debounce)
  const handleSearchChange = useCallback((val: string) => {
    updateUrl({ q: val, page: "1" });
  }, [updateUrl]);

  // Sort change handler
  const handleSort = useCallback((key: string, dir: "asc" | "desc") => {
    updateUrl({ sort: key, dir, page: "1" });
  }, [updateUrl]);

  // Category filter change
  const handleCategoryFilter = useCallback((catId: string | null) => {
    updateUrl({ cat: catId ?? "", page: "1" });
  }, [updateUrl]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const qs = new URLSearchParams({
      page: String(page),
      pageSize: String(PAGE_SIZE),
      sort: sortField,
      dir: sortDir,
    });
    if (searchQuery.trim()) qs.set("q", searchQuery.trim());
    if (flagFilter) qs.set("flag", flagFilter);
    if (categoryFilter) qs.set("cat", categoryFilter);

    try {
      const res = await adminFetch(apiUrl(`/admin/products?${qs.toString()}`));
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? `Failed to load products (${res.status})`);
      }
      const data = await res.json();
      setProducts(data.products ?? []);
      setCount(typeof data.total === "number" ? data.total : (data.products?.length ?? 0));
      setSelected(new Set());
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t("Admin.Common.networkError"));
    } finally {
      setLoading(false);
    }
  }, [page, searchQuery, flagFilter, sortField, sortDir, categoryFilter, t]);

  useEffect(() => { load(); }, [load]);

  // Selection helpers
  const allSelected = products.length > 0 && selected.size === products.length;
  const toggleSelect = (id: string) => setSelected((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(products.map((p) => p.id)));

  // Bulk actions
  const handleBulkFlag = async (field: string, value: boolean) => {
    const ids = [...selected];
    setActionError(null);
    try {
      const res = await adminFetch(apiUrl("/admin/products/bulk-flag"), {
        method: "PATCH",
        body: JSON.stringify({ ids, field, value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(data.error ?? `Failed to update products (${res.status})`);
        return;
      }
      const confirmedIds = new Set<string>(
        Array.isArray(data.updatedIds) ? data.updatedIds : ids,
      );
      setProducts((prev) => prev.map((p) => confirmedIds.has(p.id) ? { ...p, [field]: value } : p));
      setSelected((prev) => {
        const next = new Set(prev);
        for (const id of confirmedIds) next.delete(id);
        return next;
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t("Admin.Common.networkError"));
    }
  };

  const handleBulkDelete = () => {
    const ids = [...selected];
    setConfirmState({
      open: true,
      title: t("Admin.Products.bulkDeleteTitle"),
      message: t("Admin.Products.bulkDeleteMessage").replace("{count}", String(ids.length)),
      onConfirm: async () => {
        setConfirmState((s) => ({ ...s, open: false }));
        setActionError(null);
        try {
          const res = await adminFetch(apiUrl("/admin/products/bulk"), {
            method: "DELETE",
            body: JSON.stringify({ ids }),
          });
          const data = await res.json().catch(() => ({}));
          const deletedIds: string[] = Array.isArray(data.deleted)
            ? data.deleted
            : res.ok
              ? ids
              : [];
          const failedList: Array<{ id: string; error: string }> = Array.isArray(data.failed) ? data.failed : [];

          if (deletedIds.length > 0) {
            const deletedSet = new Set(deletedIds);
            setProducts((prev) => prev.filter((p) => !deletedSet.has(p.id)));
            setCount((c) => Math.max(0, c - deletedSet.size));
            setSelected((prev) => {
              const next = new Set(prev);
              for (const did of deletedSet) next.delete(did);
              return next;
            });
          }

          if (!res.ok || failedList.length > 0) {
            setActionError(
              data.error ??
                (failedList.length > 0
                  ? `${failedList.length} product(s) could not be deleted: ${failedList[0].error}`
                  : `Failed to delete products (${res.status})`),
            );
          }
        } catch (err) {
          setActionError(err instanceof Error ? err.message : t("Admin.Common.networkError"));
        }
      },
    });
  };

  const handleDelete = (id: string) => {
    setConfirmState({
      open: true,
      title: t("Admin.Products.deleteTitle"),
      message: t("Admin.Products.deleteMessage"),
      onConfirm: async () => {
        setConfirmState((s) => ({ ...s, open: false }));
        setActionError(null);
        try {
          const res = await adminFetch(apiUrl(`/admin/products/${id}`), { method: "DELETE" });
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            setActionError(data.error ?? `Failed to delete product (${res.status})`);
            return;
          }
          setProducts((prev) => prev.filter((p) => p.id !== id));
          setCount((c) => Math.max(0, c - 1));
          setSelected((prev) => {
            if (!prev.has(id)) return prev;
            const next = new Set(prev);
            next.delete(id);
            return next;
          });
        } catch (err) {
          setActionError(err instanceof Error ? err.message : t("Admin.Common.networkError"));
        }
      },
    });
  };

  // #340: a gift box is edited, and its copy opens, on the gift box page.
  const editHref = (id: string, kind?: string) => (kind === "bundle" ? `/admin/gift-boxes/${id}` : `/admin/products/${id}/edit`);

  const handleDuplicate = async (id: string, kind?: string) => {
    setActionError(null);
    try {
      const res = await adminFetch(apiUrl(`/admin/products/${id}/duplicate`), { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(data.error ?? `Failed to duplicate product (${res.status})`);
        return;
      }
      if (data.id) {
        navigate(editHref(data.id, kind));
      } else {
        setActionError("Failed to duplicate product: missing ID");
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t("Admin.Common.networkError"));
    }
  };

  const setFlag = (flag: FlagFilter) => {
    updateUrl({ flag, page: "1" });
  };

  const buildPageHref = (p: number) => {
    const ps = new URLSearchParams();
    if (p > 1) ps.set("page", String(p));
    if (searchQuery) ps.set("q", searchQuery);
    if (flagFilter) ps.set("flag", flagFilter);
    if (sortField !== "sort_order" || sortDir !== "asc") { ps.set("sort", sortField); ps.set("dir", sortDir); }
    if (categoryFilter) ps.set("cat", categoryFilter);
    return `/admin/products${ps.toString() ? `?${ps.toString()}` : ""}`;
  };

  const totalPages = Math.ceil(count / PAGE_SIZE);

  // Column count for empty states
  const colSpan = 9;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">{t("Admin.Products.title")}</h1>
        <div className="flex items-center gap-2">
          <Link href="/admin/products/import" className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium border hover:bg-muted transition">
            {t("Admin.ProductImport.importButton")}
          </Link>
          <Link href="/admin/products/new" className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition">
            <Plus size={16} /> {t("Admin.Products.newProduct")}
          </Link>
        </div>
      </div>

      {/* Search + filter bar (task 5.1: SearchInput, task 5.3: CategoryFilter) */}
      <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
        <SearchInput
          placeholder={t("Admin.Products.searchPlaceholder")}
          value={searchQuery}
          onChange={handleSearchChange}
          debounceMs={350}
        />

        <select value={flagFilter} onChange={(e) => setFlag(e.target.value as FlagFilter)}
          className="px-3 py-1.5 rounded-lg border border-border bg-background text-sm focus:outline-none w-full sm:w-auto">
          <option value="">{t("Admin.Products.allProducts")}</option>
          <option value="featured">{t("Admin.Products.featuredOnly")}</option>
          <option value="sale">{t("Admin.Products.onSaleOnly")}</option>
          <option value="deal">{t("Admin.Products.dealOfDayOnly")}</option>
          <option value="low_stock">{t("Admin.Products.lowStock")}</option>
          <option value="out_of_stock">{t("Admin.Products.outOfStock")}</option>
        </select>

        <CategoryFilter value={categoryFilter || null} onFilter={handleCategoryFilter} />

        <span className="text-sm text-muted-foreground sm:ml-auto">
          {t("Admin.Products.productCount").replace("{count}", String(count))}{searchQuery && ` ${t("Admin.Products.matchingSearch").replace("{query}", searchQuery)}`}
        </span>
      </div>

      {/* Bulk action bar (task 5.4: added onBulkPrice) */}
      <BulkBar
        count={selected.size}
        onFlag={handleBulkFlag}
        onDelete={handleBulkDelete}
        onBulkPrice={() => setBulkPriceOpen(true)}
        onClear={() => setSelected(new Set())}
      />

      {loadError && (
        <div role="alert" className="bg-destructive/10 border border-destructive/20 rounded-xl px-4 py-3 flex items-center justify-between gap-4 text-sm text-destructive">
          <span>{loadError}</span>
          <button type="button" onClick={load} className="px-3 py-2.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition">
            {t("Admin.Common.retry")}
          </button>
        </div>
      )}

      {actionError && (
        <div role="alert" className="bg-destructive/10 border border-destructive/20 rounded-xl px-4 py-3 flex items-center justify-between gap-4 text-sm text-destructive">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} className="text-xs font-medium underline hover:no-underline shrink-0">
            {t("Admin.Common.cancel")}
          </button>
        </div>
      )}

      {/* Table */}
      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="admin-cards w-full md:min-w-[820px] text-sm">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="px-4 py-3 w-8">
                  <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label={t("Admin.Common.selected").replace("{count}", String(products.length))} className="w-4 h-4 cursor-pointer" />
                </th>
                {/* Task 5.2: SortableHeader for Product (name) */}
                <SortableHeader label={t("Admin.Products.colProduct")} sortKey="name" currentSort={sortField} currentDir={sortDir} onSort={handleSort} className="text-left" />
                <th className="text-left px-4 py-3 font-medium">{t("Admin.Products.colSku")}</th>
                <th className="text-left px-4 py-3 font-medium">{t("Admin.Products.colBrand")}</th>
                {/* Task 5.2: SortableHeader for Price */}
                <SortableHeader label={t("Admin.Products.colPrice")} sortKey="price" currentSort={sortField} currentDir={sortDir} onSort={handleSort} className="text-right" />
                {/* Task 5.2: SortableHeader for Stock */}
                <SortableHeader label={t("Admin.Products.colStock")} sortKey="stock" currentSort={sortField} currentDir={sortDir} onSort={handleSort} className="text-right" />
                <th className="text-left px-4 py-3 font-medium">{t("Admin.Products.colFlags")}</th>
                <th className="text-right px-4 py-3 font-medium">{t("Admin.Products.colActions")}</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={colSpan} className="px-4 py-12 text-center text-muted-foreground">{t("Admin.Common.loading")}</td></tr>
              ) : products.length === 0 ? (
                <TableEmptyState
                  colSpan={colSpan}
                  message={
                    searchQuery || flagFilter || categoryFilter
                      ? t("Admin.Products.emptyFiltered")
                      : <span>{t("Admin.Products.emptyState")} <Link href="/admin/products/new" className="text-brand hover:underline">{t("Admin.Products.emptyAction")}</Link></span>
                  }
                />
              ) : products.map((p: any) => {
                const sortedImgs = [...(p.product_images ?? [])].sort((a: any, b: any) => a.sort_order - b.sort_order);
                const img = sortedImgs[0]?.url ?? null;
                const title = getTranslatedField(p.product_translations, locale, "title", t("Admin.Products.untitled"));
                return (
                  <tr key={p.id} className={`border-b border-border/50 hover:bg-muted/20 transition ${selected.has(p.id) ? "bg-primary/5" : ""}`}>
                    <td className="px-4 py-3">
                      <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggleSelect(p.id)} aria-label={title} className="w-4 h-4 cursor-pointer" />
                    </td>
                    <td data-label={t("Admin.Products.colProduct")} className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg overflow-hidden bg-muted shrink-0">
                          {img ? <img src={getProxyUrl(img, "thumbnail")} alt={title} className="object-cover w-full h-full" onError={(e) => { (e.currentTarget as HTMLImageElement).src = img; }} /> : <div className="w-full h-full bg-muted" />}
                        </div>
                        <span className="font-medium line-clamp-1 max-w-[180px]">{title}</span>
                      </div>
                    </td>
                    {/* Task 5.3: SKU column */}
                    <td data-label={t("Admin.Products.colSku")} className="admin-col-secondary px-4 py-3 text-muted-foreground font-mono text-xs">{p.sku ?? "—"}</td>
                    <td data-label={t("Admin.Products.colBrand")} className="admin-col-secondary px-4 py-3 text-muted-foreground text-xs">{p.brand ?? "—"}</td>
                    <td data-label={t("Admin.Products.colPrice")} className="px-4 py-3 text-right">
                      <PriceCell
                        productId={p.id}
                        initialPrice={Number(p.price)}
                        onSaved={(id, price) => setProducts((prev) => prev.map((x) => x.id === id ? { ...x, price } : x))}
                      />
                    </td>
                    <td data-label={t("Admin.Products.colStock")} className="px-4 py-3 text-right">
                      <StockCell
                        productId={p.id}
                        initialStock={Number(p.on_hand ?? 0)}
                        variantCount={typeof p.variant_count === "number" ? p.variant_count : undefined}
                        onSaved={(id, onHand) => setProducts((prev) => prev.map((x) => x.id === id ? { ...x, on_hand: onHand } : x))}
                      />
                    </td>
                    <td data-label={t("Admin.Products.colFlags")} className="admin-col-secondary px-4 py-3">
                      <div className="flex gap-1 flex-wrap">
                        {p.is_featured && <span className="text-xs bg-blue-500/20 text-blue-400 px-1.5 py-0.5 rounded">{t("Admin.Products.flagFeatured")}</span>}
                        {p.is_on_sale && <span className="text-xs bg-red-500/20 text-red-400 px-1.5 py-0.5 rounded">{t("Admin.Products.flagSale")}</span>}
                        {p.is_deal_of_day && <span className="text-xs bg-orange-500/20 text-orange-400 px-1.5 py-0.5 rounded">{t("Admin.Products.flagDeal")}</span>}
                      </div>
                    </td>
                    <td data-label={t("Admin.Products.colActions")} className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button type="button" onClick={() => handleDuplicate(p.id, p.kind)} title={t("Admin.Products.duplicate")} aria-label={t("Admin.Products.duplicate")}
                          className="p-3 md:p-1.5 rounded hover:bg-muted/50 text-muted-foreground hover:text-foreground transition">
                          <Copy size={13} aria-hidden="true" />
                        </button>
                        <Link href={editHref(p.id, p.kind)}
                          aria-label={`${t("Admin.Common.edit")} ${title}`}
                          className="p-3 md:p-1.5 rounded hover:bg-muted/50 text-muted-foreground hover:text-foreground transition">
                          <Pencil size={14} aria-hidden="true" />
                        </Link>
                        <button type="button" onClick={() => handleDelete(p.id)}
                          aria-label={`${t("Admin.Common.delete")} ${title}`}
                          className="p-3 md:p-1.5 rounded hover:bg-red-500/20 text-muted-foreground hover:text-red-400 transition">
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pagination */}
      <Pagination page={page} totalPages={totalPages} buildHref={buildPageHref} />

      {/* Task 5.4: Bulk Price Modal */}
      <BulkPriceModal
        open={bulkPriceOpen}
        onClose={() => setBulkPriceOpen(false)}
        selectedProducts={products.filter((p) => selected.has(p.id)).map((p) => ({
          id: p.id,
          price: Number(p.price),
          original_price: p.original_price != null ? Number(p.original_price) : null,
          title: getTranslatedField(p.product_translations, locale, "title", p.slug),
        }))}
        onComplete={load}
      />

      {/* Task 5.5: ConfirmDialog */}
      <ConfirmDialog
        open={confirmState.open}
        title={confirmState.title}
        message={confirmState.message}
        destructive
        cancelLabel={t("Admin.Common.cancel")}
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState((s) => ({ ...s, open: false }))}
      />
    </div>
  );
}
