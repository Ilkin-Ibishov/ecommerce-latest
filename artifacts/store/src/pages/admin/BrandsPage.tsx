import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Plus } from "lucide-react";
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n/context";
import { useAdminList } from "@/lib/hooks/useAdminList";
import { DataTable } from "@/components/admin/DataTable";
import { Pagination } from "@/components/admin/Pagination";
import { SearchInput } from "@/components/admin/SearchInput";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useConfirm } from "@/lib/hooks/useConfirm";
import type { BrandEntry } from "./brands/types";
import { BrandBannerToggle } from "./brands/BrandBannerToggle";
import { BrandEditDialog, useBrandEditor } from "./brands/BrandEditDialog";
import { buildBrandColumns, buildBrandMobileRow } from "./brands/brandColumns";

import { dButtonVariants } from "@/components/ui/button";
/**
 * Admin brand management page. Uses useAdminList + DataTable pattern.
 * Provides CRUD operations for brand entries and a global brand banner toggle.
 */
export default function BrandsPage() {
  const { t } = useI18n();
  // #541: the list needs products.view, changes products.manage; the brand banner is a store setting (owner).
  const { can, isOwner } = useAdminRole();
  const canManage = can("products.manage");
  const { confirm, dialogProps } = useConfirm();

  const [actionError, setActionError] = useState<string | null>(null);

  // Track refresh trigger to force re-fetch after mutations
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = () => setRefreshKey((k) => k + 1);

  // Reorder state: track local order of brand IDs
  const [reorderIds, setReorderIds] = useState<string[] | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);

  // Fetcher for useAdminList
  const fetcher = useCallback(
    async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
      const ps = new URLSearchParams({
        limit: String(args.limit),
        offset: String(args.offset),
      });
      if (args.search.trim()) ps.set("q", args.search.trim());
      const res = await adminFetch(`${apiUrl("/admin/brands")}?${ps.toString()}`, { signal: args.signal });
      if (!res.ok) throw new Error("Failed to fetch brands");
      const data = await res.json();
      if (Array.isArray(data)) {
        const filtered = args.search
          ? (data as BrandEntry[]).filter((b) => b.name.toLowerCase().includes(args.search.toLowerCase()))
          : (data as BrandEntry[]);
        return { rows: filtered.slice(args.offset, args.offset + args.limit), count: filtered.length };
      }
      return {
        rows: (data?.items ?? []) as BrandEntry[],
        count: typeof data?.total === "number" ? data.total : 0,
      };
    },
    [],
  );

  const { rows, count, loading, error: listError, page, totalPages, search, searchInput, setSearchInput, refetch } =
    useAdminList<BrandEntry>({
      fetcher,
      basePath: "/admin/brands",
      pageSize: 25,
      deps: [refreshKey],
    });

  // Compute the displayed rows based on reorder state; fall back to `rows` if
  // `reorderIds` is from a previous page/search before the reset effect runs.
  const displayRows = useMemo(() => {
    if (!reorderIds || reorderIds.length !== rows.length) return rows;
    const rowMap = new Map(rows.map((r) => [r.id, r]));
    const mapped = reorderIds
      .map((id) => rowMap.get(id))
      .filter((r): r is BrandEntry => r !== undefined);
    return mapped.length === rows.length ? mapped : rows;
  }, [rows, reorderIds]);

  // Determine whether order has changed from server state
  const orderChanged = useMemo(() => {
    if (!reorderIds || reorderIds.length !== rows.length) return false;
    const serverIds = rows.map((r) => r.id);
    if (!reorderIds.every((id) => serverIds.includes(id))) return false;
    return reorderIds.some((id, i) => id !== serverIds[i]);
  }, [reorderIds, rows]);

  // Reset reorderIds whenever the current page's rows change
  useEffect(() => {
    setReorderIds(rows.map((r) => r.id));
  }, [rows]);

  // Move a brand up or down in the local order
  const moveItem = (id: string, direction: "up" | "down") => {
    setReorderIds((prev) => {
      const base = prev && prev.length === rows.length ? prev : rows.map((r) => r.id);
      const idx = base.indexOf(id);
      if (idx === -1) return base;
      const newIdx = direction === "up" ? idx - 1 : idx + 1;
      if (newIdx < 0 || newIdx >= base.length) return base;
      const copy = [...base];
      [copy[idx], copy[newIdx]] = [copy[newIdx], copy[idx]];
      return copy;
    });
  };

  // Save the reordered IDs to the server (splacing page order into full list when paginated/filtered)
  const handleSaveOrder = async () => {
    if (!reorderIds || !orderChanged) return;
    setSavingOrder(true);
    setActionError(null);
    try {
      let fullIds = reorderIds;
      if (count > rows.length || search.trim() !== "") {
        const allIds: string[] = [];
        let off = 0;
        for (;;) {
          const res = await adminFetch(apiUrl(`/admin/brands?limit=200&offset=${off}`));
          if (!res.ok) throw new Error("Failed to load full brand order");
          const body = await res.json();
          const pageItems: BrandEntry[] = Array.isArray(body) ? body : (body?.items ?? []);
          allIds.push(...pageItems.map((b) => b.id));
          if (pageItems.length < 200) break;
          off += 200;
        }
        const pageSet = new Set(reorderIds);
        let cursor = 0;
        fullIds = allIds.map((id) => (pageSet.has(id) ? reorderIds[cursor++] : id));
      }
      await adminJson<{ success: boolean }>(apiUrl("/admin/brands/reorder"), {
        method: "PATCH",
        body: JSON.stringify({ ids: fullIds }),
      });
      refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t("Admin.Common.error"));
    } finally {
      setSavingOrder(false);
    }
  };

  // Toggle is_active for a brand
  const toggleActive = async (brand: BrandEntry) => {
    setActionError(null);
    try {
      await adminJson<{ success: boolean }>(apiUrl(`/admin/brands/${brand.id}`), {
        method: "PATCH",
        body: JSON.stringify({ is_active: !brand.is_active }),
      });
      refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t("Admin.Common.error"));
    }
  };

  // Delete brand
  const handleDelete = (brand: BrandEntry) => {
    confirm({
      title: t("Admin.Brands.delete"),
      message: t("Admin.Brands.confirmDelete"),
      destructive: true,
      onConfirm: async () => {
        setActionError(null);
        try {
          await adminJson(apiUrl(`/admin/brands/${brand.id}`), { method: "DELETE" });
          refresh();
        } catch (err) {
          setActionError(err instanceof Error ? err.message : t("Admin.Common.error"));
        }
      },
    });
  };

  // Build pagination href
  const buildHref = (p: number) => {
    const ps = new URLSearchParams();
    if (p > 1) ps.set("page", String(p));
    if (search) ps.set("q", search);
    const qs = ps.toString();
    return `/admin/brands${qs ? `?${qs}` : ""}`;
  };

  const editor = useBrandEditor(refresh);

  // DataTable columns
  const brandArgs = { t, reorderIds, moveItem, toggleActive, handleEdit: editor.handleEdit, handleDelete, canManage };
  const columns = buildBrandColumns(brandArgs);
  const mobileRow = buildBrandMobileRow(brandArgs);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={t("Admin.Brands.title")}
        actions={canManage && (
          <button
            onClick={editor.openNew}
            className={dButtonVariants()}
          >
            <Plus size={16} /> {t("Admin.Brands.addBrand")}
          </button>
        )}
      />

      {/* Brand Banner Toggle */}
      {isOwner && <BrandBannerToggle onError={setActionError} />}

      {/* Search */}
      <div className="flex items-center justify-between gap-3">
        <SearchInput value={searchInput} onChange={setSearchInput} debounceMs={0} />
      </div>

      {/* Save Order Button */}
      {orderChanged && (
        <div className="flex items-center gap-3 bg-primary/5 border border-primary/20 rounded-xl px-4 py-3">
          <span className="text-sm text-muted-foreground flex-1">
            {t("Admin.Brands.orderChanged")}
          </span>
          <button
            onClick={handleSaveOrder}
            disabled={savingOrder}
            className={dButtonVariants()}
          >
            {savingOrder ? t("Admin.Brands.saveOrder") + "..." : t("Admin.Brands.saveOrder")}
          </button>
        </div>
      )}

      {listError && (
        <div role="alert" className="bg-destructive/10 border border-destructive/20 rounded-xl px-4 py-3 flex items-center justify-between gap-4 text-sm text-destructive">
          <span>{listError.message}</span>
          <button type="button" onClick={refetch} className={dButtonVariants({ variant: "outline" })}>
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

      {/* Data Table */}
      <DataTable
        columns={columns}
        rows={displayRows}
        loading={loading}
        empty={
          <TableEmptyState
            message={t("Admin.Brands.emptyState")}
            colSpan={columns.length}
          />
        }
        getRowKey={(row) => row.id}
        mobileRow={mobileRow}
      />

      {/* Pagination */}
      <Pagination page={page} totalPages={totalPages} buildHref={buildHref} />

      {/* Edit/Add Modal */}
      <BrandEditDialog editor={editor} />

      {/* Confirm Dialog */}
      <ConfirmDialog
        {...dialogProps}
        confirmLabel={t("Admin.Brands.delete")}
        cancelLabel={t("Admin.Brands.cancel")}
      />
    </div>
  );
}
