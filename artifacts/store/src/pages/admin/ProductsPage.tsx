import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useEffect, useState, useCallback } from "react";
import { Link, useSearch, useLocation } from "wouter";
import { FileSpreadsheet } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { SearchInput } from "@/components/admin/SearchInput";
import { SortableHeader } from "@/components/admin/SortableHeader";
import { CategoryFilter } from "@/components/admin/CategoryFilter";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { Pagination } from "@/components/admin/Pagination";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { BulkPriceModal } from "@/components/admin/BulkPriceModal";
import { BulkBar } from "@/components/admin/BulkBar";
import { BarcodeLabelPrintDialog, type PrintableLabelItem } from "@/components/admin/BarcodeLabelPrintDialog";
import { fetchBarcodeLabels } from "@/lib/barcode-api";
import { cn, getTranslatedField } from "@/lib/utils";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { UnderlineTabs } from "@/components/ui/underline-tabs";
import { Notice } from "@/components/ui/notice";
import { ListSkeleton } from "@/components/admin/stock-ui/ListSkeleton";
import { deleteErrorText } from "./products/delete-errors";
import { ProductRow, type ProductListItem } from "./products/ProductRow";
import { productMobileRow } from "./products/product-mobile-row";
import { MobileRows } from "@/components/admin/MobileRows";
import { LazyRowActions } from "@/components/admin/LazyRowActions";
import { usePhoneLayout } from "@/lib/hooks/usePhoneLayout";
import { changeProductStatus, statusFailureText, type ProductStatus } from "./products/product-status";
import { isHistoryRefusal } from "./products/delete-errors";

import { dButtonVariants } from "@/components/ui/button";
import { D_TABLE, D_TABLE_WRAP, D_TH, D_THEAD } from "@/lib/design/d-classes";
const PAGE_SIZE = 25;
type FlagFilter = "" | "featured" | "sale" | "deal" | "low_stock" | "out_of_stock";
/** #658: "" lists active and hidden products; archived ones only under their own filter. */
type StatusFilter = "" | ProductStatus;

// ── Main page ──────────────────────────────────────────────────────────────
export default function AdminProductsPage() {
  const { t, locale } = useI18n();
  // #541: the list needs products.view; every change products.manage; the inline stock stock.adjust.
  const { can } = useAdminRole();
  const canManage = can("products.manage");
  const search = useSearch();
  const [, navigate] = useLocation();
  const params = new URLSearchParams(search);
  const page = Math.max(1, parseInt(params.get("page") ?? "1", 10));
  const searchQuery = params.get("q") ?? "";
  const flagFilter = (params.get("flag") ?? "") as FlagFilter;
  const sortField = params.get("sort") ?? "sort_order";
  const sortDir = (params.get("dir") ?? "asc") as "asc" | "desc";
  const categoryFilter = params.get("cat") ?? "";
  const statusParam = params.get("status") ?? "";
  const statusFilter: StatusFilter = statusParam === "active" || statusParam === "hidden" || statusParam === "archived" ? statusParam : "";

  const [products, setProducts] = useState<any[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkPriceOpen, setBulkPriceOpen] = useState(false);
  const [labelPrintItems, setLabelPrintItems] = useState<PrintableLabelItem[] | null>(null);

  // ConfirmDialog state (task 5.5)
  const [confirmState, setConfirmState] = useState<{ open: boolean; title: string; message: string; onConfirm: () => void; confirmLabel?: string; destructive?: boolean }>({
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
      status: statusFilter,
      page: String(page),
    };
    const merged = { ...current, ...overrides };
    // Remove defaults/empty
    if (merged.page === "1") delete merged.page;
    if (!merged.q) delete merged.q;
    if (!merged.flag) delete merged.flag;
    if (merged.sort === "sort_order" && merged.dir === "asc") { delete merged.sort; delete merged.dir; }
    if (!merged.cat) delete merged.cat;
    if (!merged.status) delete merged.status;
    Object.entries(merged).forEach(([k, v]) => { if (v) p.set(k, v); });
    const qs = p.toString();
    navigate(`/admin/products${qs ? `?${qs}` : ""}`, { replace: true });
  }, [searchQuery, flagFilter, sortField, sortDir, categoryFilter, statusFilter, page, navigate]);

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
    if (statusFilter) qs.set("status", statusFilter);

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
  }, [page, searchQuery, flagFilter, sortField, sortDir, categoryFilter, statusFilter, t]);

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

  // #658: hide, archive or restore. A product that leaves the list being shown drops out of it; one that stays shows
  // its new pill. Archiving asks first and says how many units are on the shelf (they stay in stock).
  const applyStatus = async (ids: string[], next: ProductStatus) => {
    setActionError(null);
    const result = await changeProductStatus(ids, next);
    if (result.error) {
      setActionError(result.error === "network" ? t("Admin.Common.networkError") : t("Admin.Common.error"));
      return;
    }
    const changed = new Set(result.updated);
    const staysInView = statusFilter ? next === statusFilter : next !== "archived";
    setProducts((prev) => staysInView
      ? prev.map((p) => (changed.has(p.id) ? { ...p, status: next } : p))
      : prev.filter((p) => !changed.has(p.id)));
    if (!staysInView) setCount((c) => Math.max(0, c - changed.size));
    setSelected((prev) => {
      const n = new Set(prev);
      for (const id of changed) n.delete(id);
      return n;
    });
    if (result.failed.length > 0) setActionError(statusFailureText(t, result.failed));
  };

  const askStatus = (ids: string[], next: ProductStatus) => {
    if (next !== "archived") { void applyStatus(ids, next); return; }
    const rows = products.filter((p) => ids.includes(p.id)) as ProductListItem[];
    const units = rows.reduce((sum, r) => sum + Math.max(0, Number(r.on_hand ?? 0)), 0);
    const one = rows.length === 1 ? getTranslatedField(rows[0]!.product_translations, locale, "title", t("Admin.Products.untitled")) : null;
    setConfirmState({
      open: true,
      title: t("Admin.Products.status.archiveTitle"),
      message: [
        one ? t("Admin.Products.status.archiveOne").replace("{title}", one) : t("Admin.Products.status.archiveMany").replace("{count}", String(ids.length)),
        units > 0 ? t("Admin.Products.status.archiveStock").replace("{units}", String(units)) : "",
      ].filter(Boolean).join(" "),
      confirmLabel: t("Admin.Products.status.archive"),
      destructive: false,
      onConfirm: () => {
        setConfirmState((st) => ({ ...st, open: false }));
        void applyStatus(ids, "archived");
      },
    });
  };

  // #658: a product with history cannot be deleted; the refusal offers to archive it instead.
  const offerArchive = (ids: string[]) => {
    setConfirmState({
      open: true,
      title: t("Admin.Products.status.offerTitle"),
      message: t("Admin.Products.status.offerMessage").replace("{count}", String(ids.length)),
      confirmLabel: t("Admin.Products.status.archive"),
      destructive: false,
      onConfirm: () => {
        setConfirmState((st) => ({ ...st, open: false }));
        void applyStatus(ids, "archived");
      },
    });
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

          const historyIds = failedList.filter(isHistoryRefusal).map((f) => f.id);
          if (historyIds.length > 0 && historyIds.length === failedList.length) {
            offerArchive(historyIds);
          } else if (!res.ok || failedList.length > 0) {
            setActionError(deleteErrorText(t, data));
          }
        } catch {
          setActionError(t("Admin.Common.networkError"));
        }
      },
    });
  };

  const handleDelete = (id: string) => {
    const row = products.find((x) => x.id === id) as ProductListItem | undefined;
    const name = row ? getTranslatedField(row.product_translations, locale, "title", t("Admin.Products.untitled")) : "";
    setConfirmState({
      open: true,
      title: t("Admin.Products.deleteTitle"),
      message: t("Admin.Products.deleteMessage").replace("{title}", name).replace("{stock}", String(row?.on_hand ?? 0)),
      onConfirm: async () => {
        setConfirmState((s) => ({ ...s, open: false }));
        setActionError(null);
        try {
          const res = await adminFetch(apiUrl(`/admin/products/${id}`), { method: "DELETE" });
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            if (isHistoryRefusal(data)) offerArchive([id]);
            else setActionError(deleteErrorText(t, data));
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
        } catch {
          setActionError(t("Admin.Common.networkError"));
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
    if (statusFilter) ps.set("status", statusFilter);
    return `/admin/products${ps.toString() ? `?${ps.toString()}` : ""}`;
  };

  const totalPages = Math.ceil(count / PAGE_SIZE);

  // Column count for empty states
  const colSpan = 5;

  const flagTabs = [
    { value: "" as FlagFilter, label: t("Admin.Products.allProducts") },
    { value: "low_stock" as FlagFilter, label: t("Admin.Products.lowStock") },
    { value: "out_of_stock" as FlagFilter, label: t("Admin.Products.outOfStock") },
    { value: "featured" as FlagFilter, label: t("Admin.Products.featuredOnly") },
    { value: "sale" as FlagFilter, label: t("Admin.Products.onSaleOnly") },
    { value: "deal" as FlagFilter, label: t("Admin.Products.dealOfDayOnly") },
  ];
  const showSkeleton = useDelayedFlag(loading);
  const phone = usePhoneLayout();

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={t("Admin.Products.title")}
        subtitle={
          <>
            {t("Admin.Products.productCount").replace("{count}", String(count))}
            {searchQuery && ` ${t("Admin.Products.matchingSearch").replace("{query}", searchQuery)}`}
          </>
        }
        actions={canManage && (phone ? (
          // #943 A2: on a phone the import sits behind "⋯"; adding a product is the bottom menu's "+".
          <LazyRowActions title={t("Admin.Products.title")} actions={[{ label: t("Admin.ProductImport.importButton"), onSelect: () => navigate("/admin/products/import") }]} />
        ) : (
          <Link href="/admin/products/import" className={dButtonVariants({ variant: "outline" })}>
            <FileSpreadsheet aria-hidden="true" /> {t("Admin.ProductImport.importButton")}
          </Link>
        ))}
      />

      <div className="space-y-3">
        <UnderlineTabs
          asTabs
          ariaLabel={t("Admin.StockUi.products.filterLabel")}
          items={flagTabs.map((tab) => ({ key: tab.value, label: tab.label, onSelect: () => setFlag(tab.value) }))}
          active={flagFilter}
        />
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1 sm:max-w-sm">
            <SearchInput
              placeholder={t("Admin.Products.searchPlaceholder")}
              value={searchQuery}
              onChange={handleSearchChange}
              debounceMs={350}
            />
          </div>
          <CategoryFilter value={categoryFilter || null} onFilter={handleCategoryFilter} />
          <select
            value={statusFilter}
            onChange={(e) => updateUrl({ status: e.target.value, page: "1" })}
            aria-label={t("Admin.Products.status.filterLabel")}
            className="px-3 py-1.5 rounded-lg border border-border bg-background text-sm focus:outline-none w-full sm:w-auto"
          >
            <option value="">{t("Admin.Products.status.filterDefault")}</option>
            <option value="active">{t("Admin.Products.status.filterActive")}</option>
            <option value="hidden">{t("Admin.Products.status.filterHidden")}</option>
            <option value="archived">{t("Admin.Products.status.filterArchived")}</option>
          </select>
        </div>
      </div>

      {canManage && <BulkBar
        count={selected.size}
        onFlag={handleBulkFlag}
        onDelete={handleBulkDelete}
        onStatus={(next) => askStatus([...selected], next)}
        onBulkPrice={() => setBulkPriceOpen(true)}
        onPrintLabels={async () => {
          try {
            setLabelPrintItems(await fetchBarcodeLabels(Array.from(selected)));
          } catch (err) {
            setActionError(err instanceof Error ? err.message : t("Admin.Common.error"));
          }
        }}
        onClear={() => setSelected(new Set())}
      />}

      {loadError && (
        <Notice tone="danger" action={<button type="button" onClick={load} className={dButtonVariants({ variant: "outline" })}>{t("Admin.Common.retry")}</button>}>
          {loadError}
        </Notice>
      )}

      {actionError && (
        <Notice tone="danger"
          action={
            <button type="button" onClick={() => setActionError(null)} className="min-h-9 text-xs font-medium underline hover:no-underline">
              {t("Admin.Common.cancel")}
            </button>
          }
        >
          {actionError}
        </Notice>
      )}

      {phone && !loading && products.length > 0 ? (
        <MobileRows
          rows={products}
          getRowKey={(p) => p.id}
          label={t("Admin.Products.title")}
          render={productMobileRow({
            t, locale, canManage,
            editHref: (p) => editHref(p.id, p.kind),
            isSelected: (id) => selected.has(id),
            onToggle: toggleSelect,
            onDuplicate: (p) => handleDuplicate(p.id, p.kind),
            onDelete: (p) => handleDelete(p.id),
            onStatus: (p, next) => askStatus([p.id], next),
          })}
        />
      ) : (
      <div className={D_TABLE_WRAP}>
        <table className={cn(D_TABLE, "admin-cards md:min-w-[720px]")}>
          <thead className={D_THEAD}>
            <tr>
              <th className={cn(D_TH, "w-10")}>
                <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label={t("Admin.Common.selectAll")} className="size-5 cursor-pointer rounded-md accent-foreground" />
              </th>
              <SortableHeader label={t("Admin.Products.colProduct")} sortKey="name" currentSort={sortField} currentDir={sortDir} onSort={handleSort} className="text-left text-xs" />
              <SortableHeader label={t("Admin.Products.colPrice")} sortKey="price" currentSort={sortField} currentDir={sortDir} onSort={handleSort} className="w-28 text-right text-xs" />
              <SortableHeader label={t("Admin.Products.colStock")} sortKey="stock" currentSort={sortField} currentDir={sortDir} onSort={handleSort} className="w-28 text-right text-xs" />
              <th className={cn(D_TH, "w-32 text-right")}>{t("Admin.Products.colActions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={colSpan} className="py-6">
                {showSkeleton ? <ListSkeleton rows={6} /> : <span className="sr-only">{t("Admin.Common.loading")}</span>}
              </td></tr>
            ) : products.length === 0 ? (
              <TableEmptyState
                colSpan={colSpan}
                message={
                  searchQuery || flagFilter || categoryFilter || statusFilter
                    ? t("Admin.Products.emptyFiltered")
                    : <span>{t("Admin.Products.emptyState")} {canManage && <Link href="/admin/products/new" className="text-foreground underline-offset-2 hover:underline">{t("Admin.Products.emptyAction")}</Link>}</span>
                }
              />
            ) : products.map((p: ProductListItem, i: number) => (
              <ProductRow
                key={p.id}
                p={p}
                index={i}
                selected={selected.has(p.id)}
                editHref={editHref(p.id, p.kind)}
                canManage={canManage}
                canSetStock={can("stock.adjust")}
                onToggle={() => toggleSelect(p.id)}
                onDuplicate={() => handleDuplicate(p.id, p.kind)}
                onDelete={() => handleDelete(p.id)}
                onStatus={(next) => askStatus([p.id], next)}
                onPriceSaved={(id, price) => setProducts((prev) => prev.map((x) => x.id === id ? { ...x, price } : x))}
                onStockSaved={(id, onHand) => setProducts((prev) => prev.map((x) => x.id === id ? { ...x, on_hand: onHand } : x))}
              />
            ))}
          </tbody>
        </table>
      </div>
      )}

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
        destructive={confirmState.destructive ?? true}
        confirmLabel={confirmState.confirmLabel}
        cancelLabel={t("Admin.Common.cancel")}
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState((s) => ({ ...s, open: false }))}
      />

      <BarcodeLabelPrintDialog
        open={labelPrintItems !== null}
        onOpenChange={(open) => { if (!open) setLabelPrintItems(null); }}
        items={labelPrintItems ?? []}
      />
    </div>
  );
}
