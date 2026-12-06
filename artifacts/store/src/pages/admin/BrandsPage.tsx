import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Plus, Pencil, Trash2, ImageIcon, ArrowUp, ArrowDown } from "lucide-react";
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n/context";
import { useAdminList } from "@/lib/hooks/useAdminList";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { Pagination } from "@/components/admin/Pagination";
import { SearchInput } from "@/components/admin/SearchInput";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useConfirm } from "@/lib/hooks/useConfirm";

interface BrandEntry {
  id: string;
  name: string;
  logo_url: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/**
 * Admin brand management page. Uses useAdminList + DataTable pattern.
 * Provides CRUD operations for brand entries and a global brand banner toggle.
 */
export default function BrandsPage() {
  const { t } = useI18n();
  const { confirm, dialogProps } = useConfirm();

  // Brand banner toggle state
  const [bannerEnabled, setBannerEnabled] = useState(true);
  const [bannerLoading, setBannerLoading] = useState(true);
  const [togglingBanner, setTogglingBanner] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Fetch brand_banner_enabled setting on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await adminFetch(apiUrl("/admin/settings"));
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        const setting = Array.isArray(data)
          ? data.find((s: { key: string }) => s.key === "brand_banner_enabled")
          : null;
        if (setting) {
          setBannerEnabled(setting.value === "true");
        }
      } catch {
        // Keep default (enabled)
      } finally {
        if (!cancelled) setBannerLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Toggle brand banner setting
  const handleBannerToggle = async () => {
    const newValue = !bannerEnabled;
    setTogglingBanner(true);
    setActionError(null);
    try {
      await adminJson<{ success: boolean }>(apiUrl("/admin/settings"), {
        method: "PATCH",
        body: JSON.stringify({ brand_banner_enabled: newValue ? "true" : "false" }),
      });
      setBannerEnabled(newValue);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t("Admin.Common.error"));
    } finally {
      setTogglingBanner(false);
    }
  };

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

  // DataTable columns
  const columns: Column<BrandEntry>[] = [
    {
      key: "logo",
      header: t("Admin.Brands.logo"),
      cell: (row) => (
        <div className="w-10 h-10 rounded bg-muted border border-border overflow-hidden flex items-center justify-center">
          {row.logo_url ? (
            <img
              src={row.logo_url}
              alt={row.name}
              className="w-full h-full object-contain p-1"
              onError={(e) => {
                (e.target as HTMLImageElement).style.display = "none";
              }}
            />
          ) : (
            <ImageIcon size={16} className="text-muted-foreground/40" />
          )}
        </div>
      ),
      className: "w-16",
    },
    {
      key: "name",
      header: t("Admin.Brands.name"),
      cell: (row) => <span className="font-medium">{row.name}</span>,
    },
    {
      key: "status",
      header: t("Admin.Brands.status"),
      cell: (row) => (
        <button
          onClick={() => toggleActive(row)}
          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${
            row.is_active ? "bg-primary" : "bg-muted"
          }`}
          role="switch"
          aria-checked={row.is_active}
          aria-label={`${row.name} ${t("Admin.Brands.status")}`}
        >
          <span
            className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
              row.is_active ? "translate-x-6" : "translate-x-1"
            }`}
          />
        </button>
      ),
      className: "w-24",
    },
    {
      key: "actions",
      header: t("Admin.Brands.actions"),
      cell: (row) => {
        const idx = reorderIds ? reorderIds.indexOf(row.id) : -1;
        const isFirst = idx === 0;
        const isLast = idx === (reorderIds ? reorderIds.length - 1 : 0);
        return (
          <div className="flex items-center gap-1">
            <button
              onClick={() => moveItem(row.id, "up")}
              disabled={isFirst}
              className="p-2 rounded-lg text-muted-foreground hover:bg-muted transition disabled:opacity-30 disabled:cursor-not-allowed"
              aria-label={`${t("Admin.Brands.moveUp")} ${row.name}`}
            >
              <ArrowUp size={15} />
            </button>
            <button
              onClick={() => moveItem(row.id, "down")}
              disabled={isLast}
              className="p-2 rounded-lg text-muted-foreground hover:bg-muted transition disabled:opacity-30 disabled:cursor-not-allowed"
              aria-label={`${t("Admin.Brands.moveDown")} ${row.name}`}
            >
              <ArrowDown size={15} />
            </button>
            <button
              onClick={() => handleEdit(row)}
              className="p-2 rounded-lg text-muted-foreground hover:bg-muted transition"
              aria-label={`${t("Admin.Brands.edit")} ${row.name}`}
            >
              <Pencil size={15} />
            </button>
            <button
              onClick={() => handleDelete(row)}
              className="p-2 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition"
              aria-label={`${t("Admin.Brands.delete")} ${row.name}`}
            >
              <Trash2 size={15} />
            </button>
          </div>
        );
      },
      className: "w-36",
    },
  ];

  // Edit/Add modal state
  const [editModal, setEditModal] = useState<{ open: boolean; brand: BrandEntry | null }>({
    open: false,
    brand: null,
  });
  const [editForm, setEditForm] = useState({ name: "", logo_url: "" });
  const [editSaving, setEditSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; logo_url?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const brandNameId = useId();
  const brandNameErrorId = useId();
  const brandLogoId = useId();
  const brandLogoErrorId = useId();

  const handleEdit = (brand: BrandEntry) => {
    setEditForm({ name: brand.name, logo_url: brand.logo_url });
    setFieldErrors({});
    setFormError(null);
    setEditModal({ open: true, brand });
  };

  const validateForm = (): boolean => {
    const errors: { name?: string; logo_url?: string } = {};
    const trimmedName = editForm.name.trim();
    if (!trimmedName || trimmedName.length < 1 || trimmedName.length > 100) {
      errors.name = t("Admin.Brands.nameRequired");
    }
    const trimmedUrl = editForm.logo_url.trim();
    if (!trimmedUrl || (!trimmedUrl.startsWith("data:image/svg+xml") && !trimmedUrl.startsWith("https://"))) {
      errors.logo_url = t("Admin.Brands.invalidUrl");
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleEditSave = async () => {
    if (!validateForm()) return;
    setEditSaving(true);
    setFieldErrors({});
    setFormError(null);
    try {
      let res: Response;
      if (editModal.brand) {
        res = await adminFetch(apiUrl(`/admin/brands/${editModal.brand.id}`), {
          method: "PATCH",
          body: JSON.stringify(editForm),
        });
      } else {
        res = await adminFetch(apiUrl("/admin/brands"), {
          method: "POST",
          body: JSON.stringify(editForm),
        });
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (res.status === 409) {
          setFieldErrors({ name: t("Admin.Brands.nameExists") });
        } else if (res.status === 400) {
          const msg = typeof data.error === "string" ? data.error : "";
          if (msg.toLowerCase().includes("logo") || msg.toLowerCase().includes("url")) {
            setFieldErrors({ logo_url: t("Admin.Brands.invalidUrl") });
          } else if (msg.toLowerCase().includes("name")) {
            setFieldErrors({ name: msg });
          } else {
            setFormError(msg || t("Admin.Brands.saveFailed"));
          }
        } else {
          setFormError(t("Admin.Brands.saveFailed"));
        }
        return;
      }
      setEditModal({ open: false, brand: null });
      refresh();
    } catch {
      setFormError(t("Admin.Brands.saveFailed"));
    } finally {
      setEditSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("Admin.Brands.title")}</h1>
        <button
          onClick={() => {
            setEditForm({ name: "", logo_url: "" });
            setFieldErrors({});
            setFormError(null);
            setEditModal({ open: true, brand: null });
          }}
          className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition"
        >
          <Plus size={16} /> {t("Admin.Brands.addBrand")}
        </button>
      </div>

      {/* Brand Banner Toggle */}
      <div className="bg-card border border-border rounded-xl px-4 py-3 flex items-center justify-between">
        <span className="text-sm font-medium">{t("Admin.Brands.showBanner")}</span>
        <button
          onClick={handleBannerToggle}
          disabled={bannerLoading || togglingBanner}
          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50 ${
            bannerEnabled ? "bg-primary" : "bg-muted"
          }`}
          role="switch"
          aria-checked={bannerEnabled}
          aria-label={t("Admin.Brands.showBanner")}
        >
          <span
            className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
              bannerEnabled ? "translate-x-6" : "translate-x-1"
            }`}
          />
        </button>
      </div>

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
            className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition disabled:opacity-50"
          >
            {savingOrder ? t("Admin.Brands.saveOrder") + "..." : t("Admin.Brands.saveOrder")}
          </button>
        </div>
      )}

      {listError && (
        <div role="alert" className="bg-destructive/10 border border-destructive/20 rounded-xl px-4 py-3 flex items-center justify-between gap-4 text-sm text-destructive">
          <span>{listError.message}</span>
          <button type="button" onClick={refetch} className="px-3 py-1 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition">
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
      />

      {/* Pagination */}
      <Pagination page={page} totalPages={totalPages} buildHref={buildHref} />

      {/* Edit/Add Modal */}
      {editModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-background border border-border rounded-2xl w-full max-w-md shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-border">
              <h2 className="font-bold text-lg">
                {editModal.brand ? t("Admin.Brands.edit") : t("Admin.Brands.addBrand")}
              </h2>
              <button
                onClick={() => setEditModal({ open: false, brand: null })}
                className="p-2 rounded-lg hover:bg-accent transition"
                aria-label={t("Admin.Brands.cancel")}
              >
                ✕
              </button>
            </div>
            <div className="p-6 space-y-4">
              {formError && (
                <div role="alert" className="bg-destructive/10 border border-destructive/20 text-destructive text-xs px-3 py-2 rounded-lg">
                  {formError}
                </div>
              )}
              <div>
                <label htmlFor={brandNameId} className="block text-sm font-medium mb-1">
                  {t("Admin.Brands.brandName")}
                </label>
                <input
                  id={brandNameId}
                  type="text"
                  value={editForm.name}
                  aria-invalid={Boolean(fieldErrors.name)}
                  aria-describedby={fieldErrors.name ? brandNameErrorId : undefined}
                  onChange={(e) => {
                    setEditForm((f) => ({ ...f, name: e.target.value }));
                    setFieldErrors((errs) => ({ ...errs, name: undefined }));
                    setFormError(null);
                  }}
                  className={`w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring ${
                    fieldErrors.name ? "border-destructive" : "border-border"
                  }`}
                  placeholder={t("Admin.Brands.brandName")}
                />
                {fieldErrors.name && (
                  <p id={brandNameErrorId} className="text-destructive text-xs mt-1">{fieldErrors.name}</p>
                )}
              </div>
              <div>
                <label htmlFor={brandLogoId} className="block text-sm font-medium mb-1">
                  {t("Admin.Brands.logoUrl")}
                </label>
                <input
                  id={brandLogoId}
                  type="text"
                  value={editForm.logo_url}
                  aria-invalid={Boolean(fieldErrors.logo_url)}
                  aria-describedby={fieldErrors.logo_url ? brandLogoErrorId : undefined}
                  onChange={(e) => {
                    setEditForm((f) => ({ ...f, logo_url: e.target.value }));
                    setFieldErrors((errs) => ({ ...errs, logo_url: undefined }));
                    setFormError(null);
                  }}
                  className={`w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring ${
                    fieldErrors.logo_url ? "border-destructive" : "border-border"
                  }`}
                  placeholder={t("Admin.Brands.logoUrl")}
                />
                {fieldErrors.logo_url && (
                  <p id={brandLogoErrorId} className="text-destructive text-xs mt-1">{fieldErrors.logo_url}</p>
                )}
              </div>
            </div>
            <div className="flex gap-3 px-6 pb-6">
              <button
                onClick={handleEditSave}
                disabled={editSaving}
                className="flex-1 py-2.5 bg-primary text-primary-foreground rounded-lg font-medium hover:bg-primary/90 transition disabled:opacity-50"
              >
                {editSaving ? t("Admin.Brands.save") + "..." : t("Admin.Brands.save")}
              </button>
              <button
                onClick={() => setEditModal({ open: false, brand: null })}
                className="px-5 py-2.5 bg-muted/50 text-muted-foreground rounded-lg hover:bg-muted transition text-sm"
              >
                {t("Admin.Brands.cancel")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Dialog */}
      <ConfirmDialog
        {...dialogProps}
        confirmLabel={t("Admin.Brands.delete")}
        cancelLabel={t("Admin.Brands.cancel")}
      />
    </div>
  );
}
