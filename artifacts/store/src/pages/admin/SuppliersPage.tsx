import { useState, useEffect, useCallback } from "react";
import { Plus, Edit2, Trash2, Building2 } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { SupplierModal, type SupplierItem } from "@/components/admin/SupplierModal";

export default function SuppliersPage() {
  const { t } = useI18n();
  const { isAdmin } = useAdminRole();
  const { confirm, dialogProps } = useConfirm();
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<SupplierItem | null>(null);

  const fetchSuppliers = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const data = await adminJson<SupplierItem[]>(apiUrl("/admin/suppliers"));
      setSuppliers(Array.isArray(data) ? data : []);
    } catch (err: unknown) {
      setSuppliers([]);
      setLoadError(err instanceof Error ? err.message : "Failed to load suppliers");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSuppliers();
  }, [fetchSuppliers]);

  const handleDelete = (supplier: SupplierItem) => {
    confirm({
      title: t("Admin.Common.delete"),
      message: t("Admin.Suppliers.deleteConfirm"),
      destructive: true,
      onConfirm: async () => {
        try {
          setActionError(null);
          await adminJson<{ success: boolean }>(apiUrl(`/admin/suppliers/${supplier.id}`), { method: "DELETE" });
          fetchSuppliers();
        } catch (err: unknown) {
          setActionError(err instanceof Error ? err.message : t("Admin.Common.error"));
        }
      },
    });
  };

  const filtered = suppliers.filter((s) => {
    if (statusFilter === "active" && !s.is_active) return false;
    if (statusFilter === "inactive" && s.is_active) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      const matchName = s.name.toLowerCase().includes(q);
      const matchContact = s.contact_info?.toLowerCase().includes(q) ?? false;
      const matchNotes = s.notes?.toLowerCase().includes(q) ?? false;
      return matchName || matchContact || matchNotes;
    }
    return true;
  });

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <Building2 size={24} className="text-primary" />
            {t("Admin.Suppliers.title")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("Admin.Suppliers.subtitle")}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingSupplier(null);
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition"
        >
          <Plus size={16} />
          {t("Admin.Suppliers.addSupplier")}
        </button>
      </div>

      {actionError && (
        <div role="alert" aria-live="polite" className="p-3 text-sm text-destructive bg-destructive/10 rounded-lg">
          {actionError}
        </div>
      )}

      <search className="flex flex-col sm:flex-row gap-3">
        <input
          type="search"
          name="supplier_search"
          aria-label={t("Admin.Suppliers.searchPlaceholder")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("Admin.Suppliers.searchPlaceholder")}
          className="px-3 py-2 text-sm bg-background border border-border rounded-lg max-w-xs focus:outline-none focus:ring-1 focus:ring-primary"
        />
        <div className="flex gap-1 border border-border rounded-lg p-1 bg-muted/20">
          {(["all", "active", "inactive"] as const).map((key) => (
            <button
              type="button"
              key={key}
              onClick={() => setStatusFilter(key)}
              className={`px-3 py-1 text-xs rounded-md font-medium transition ${
                statusFilter === key
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {key === "all"
                ? t("Admin.Suppliers.all")
                : key === "active"
                  ? t("Admin.Suppliers.active")
                  : t("Admin.Suppliers.inactive")}
            </button>
          ))}
        </div>
      </search>

      {loading ? (
        <div className="text-center py-12 text-sm text-muted-foreground">{t("Admin.Common.loading")}</div>
      ) : loadError ? (
        <div
          role="alert"
          aria-live="polite"
          className="bg-destructive/10 border border-destructive/30 text-destructive rounded-xl px-5 py-4 flex items-center justify-between gap-4 flex-wrap"
        >
          <div className="space-y-0.5">
            <p className="text-sm font-semibold">{t("Admin.Common.error")}</p>
            <p className="text-xs opacity-90">{loadError}</p>
          </div>
          <button
            type="button"
            onClick={() => void fetchSuppliers()}
            className="px-3 py-1.5 rounded-lg border border-destructive/40 bg-background text-foreground text-xs font-medium hover:bg-muted transition"
          >
            {t("Admin.Common.retry")}
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-12 border border-dashed border-border rounded-xl text-sm text-muted-foreground">
          {t("Admin.Suppliers.empty")}
        </div>
      ) : (
        <div className="border border-border rounded-xl overflow-hidden bg-card">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/40 border-b border-border text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">{t("Admin.Suppliers.name")}</th>
                  <th className="px-4 py-3">{t("Admin.Suppliers.phone")}</th>
                  <th className="px-4 py-3">{t("Admin.Suppliers.notes")}</th>
                  <th className="px-4 py-3">{t("Admin.Suppliers.status")}</th>
                  <th className="px-4 py-3 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-muted/30 transition">
                    <td className="px-4 py-3 font-medium text-foreground">{s.name}</td>
                    <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{s.contact_info ?? "—"}</td>
                    <td className="px-4 py-3 text-xs text-muted-foreground max-w-xs truncate">{s.notes ?? "—"}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block px-2 py-0.5 text-[11px] font-medium rounded-full ${
                          s.is_active
                            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {s.is_active ? t("Admin.Suppliers.active") : t("Admin.Suppliers.inactive")}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSupplier(s);
                            setModalOpen(true);
                          }}
                          className="p-1.5 rounded hover:bg-muted text-muted-foreground transition"
                          title={t("Admin.Common.edit")}
                          aria-label={t("Admin.Common.edit")}
                        >
                          <Edit2 size={14} />
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleDelete(s)}
                            className="p-1.5 rounded hover:bg-destructive/10 text-destructive transition"
                            title={t("Admin.Common.delete")}
                            aria-label={t("Admin.Common.delete")}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <SupplierModal
        open={modalOpen}
        supplier={editingSupplier}
        onClose={() => setModalOpen(false)}
        onSaved={fetchSuppliers}
      />

      <ConfirmDialog
        {...dialogProps}
        confirmLabel={t("Admin.Common.delete")}
        cancelLabel={t("Admin.Common.cancel")}
      />
    </div>
  );
}
