import { useEffect, useState, useMemo } from "react";
import { Building2, RefreshCw, AlertCircle, ShieldAlert } from "lucide-react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { SearchInput } from "@/components/admin/SearchInput";
import { Badge } from "@/components/ui/badge";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { StockLevel } from "@/components/admin/stock-ui/StockLevel";
import { stockTone } from "@/components/admin/stock-ui/stock-tone";

import { dButtonVariants } from "@/components/ui/button";
interface ReorderItem {
  variant_id: string; product_id: string; product_title: string; variant_sku: string;
  barcode: string | null; unit_of_measure: string; supplier_id: string | null;
  supplier_name: string | null; supplier_contact: string | null; on_hand: number;
  reserved_quantity: number; available_quantity: number | null; units_sold_window: number;
  sales_count: number; velocity: number; days_of_cover: number | null;
  suggested_qty: number | null; has_enough_data: boolean;
}

interface SupplierGroup {
  name: string;
  contact: string | null;
  items: ReorderItem[];
}

export default function ReorderPage() {
  const { t } = useI18n();
  const { isAdmin, loading: roleLoading } = useAdminRole();
  const [items, setItems] = useState<ReorderItem[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminJson<{ suggestions: ReorderItem[]; count: number }>(
        apiUrl("/admin/inventory/signals/reorder"),
      );
      setItems(data.suggestions ?? []);
    } catch (err: any) {
      setError(err?.message || "Failed to load");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!roleLoading) {
      if (isAdmin) {
        loadData();
      } else {
        setLoading(false);
      }
    }
  }, [roleLoading, isAdmin]);

  const groups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const map = new Map<string, SupplierGroup>();
    for (const item of items) {
      if (q) {
        const match =
          item.product_title.toLowerCase().includes(q) ||
          item.variant_sku.toLowerCase().includes(q) ||
          (item.supplier_name?.toLowerCase().includes(q) ?? false);
        if (!match) continue;
      }
      const key = item.supplier_name || t("Admin.Reorder.unassignedSupplier");
      const group = map.get(key) ?? { name: key, contact: item.supplier_contact || null, items: [] };
      group.items.push(item);
      map.set(key, group);
    }
    return Array.from(map.values());
  }, [items, search, t]);

  if (roleLoading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <RefreshCw className="animate-spin text-muted-foreground" size={24} />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-md mx-auto my-12 p-6 rounded-2xl border border-border bg-card text-center space-y-3">
        <ShieldAlert size={36} className="text-destructive mx-auto" aria-hidden="true" />
        <h2 className="text-lg font-bold text-foreground">{t("Admin.Layout.adminAccessRequired")}</h2>
        <p className="text-xs text-muted-foreground">{t("Admin.Reorder.ownerOnlyNotice")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        back={{ href: "/admin/inventory", label: t("Admin.Reorder.backToInventory") }}
        title={t("Admin.Reorder.title")}
        subtitle={t("Admin.Reorder.subtitle")}
        actions={
          <>
            <SearchInput value={search} onChange={setSearch} />
            <button type="button" onClick={loadData} disabled={loading} className={dButtonVariants({ variant: "outline" })}>
              <RefreshCw className={loading ? "motion-safe:animate-spin" : ""} aria-hidden="true" />
              {t("Common.retry")}
            </button>
          </>
        }
      />

      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div key={i} className="space-y-3 rounded-2xl border border-border p-4 sm:p-6" aria-hidden="true">
              <div className="d-skeleton h-5 w-48 rounded" />
              <div className="d-skeleton h-24 rounded-[10px]" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div
          role="alert"
          aria-live="polite"
          className="d-fade flex flex-wrap items-center justify-between gap-4 rounded-[10px] bg-destructive/10 p-4 text-sm text-destructive"
        >
          <div className="flex items-center gap-2">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={loadData}
            className={dButtonVariants({ variant: "outline" })}
          >
            {t("Common.retry")}
          </button>
        </div>
      ) : groups.length === 0 ? (
        <div className="d-fade rounded-2xl bg-secondary p-8 text-center text-sm text-muted-foreground">
          {t("Admin.Reorder.emptyState")}
        </div>
      ) : (
        <div className="space-y-6">
          {groups.map((group) => (
            <section key={group.name} className="d-rise overflow-hidden rounded-2xl border border-border bg-card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary px-4 py-3.5 sm:px-5">
                <div>
                  <h2 className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
                    <Building2 size={16} aria-hidden="true" className="text-muted-foreground" />
                    {group.name}
                  </h2>
                  {group.contact && <p className="text-xs text-muted-foreground mt-0.5">{t("Admin.Reorder.contact")} {group.contact}</p>}
                </div>
                <span className="text-xs text-muted-foreground font-medium">
                  {t("Admin.Reorder.itemsCount").replace("{count}", String(group.items.length))}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="admin-cards w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs text-muted-foreground">
                      <th className="text-left px-4 py-3 font-medium">{t("Admin.Reorder.colProduct")}</th>
                      <th className="text-left px-4 py-3 font-medium">{t("Admin.Reorder.colSku")}</th>
                      <th className="text-right px-4 py-3 font-medium">{t("Admin.Reorder.colAvailable")}</th>
                      <th className="admin-col-secondary text-right px-4 py-3 font-medium">{t("Admin.Reorder.colSold")}</th>
                      <th className="admin-col-secondary text-right px-4 py-3 font-medium">{t("Admin.Reorder.colSalesCount")}</th>
                      <th className="admin-col-secondary text-right px-4 py-3 font-medium">{t("Admin.Reorder.colVelocity")}</th>
                      <th className="text-right px-4 py-3 font-medium">{t("Admin.Reorder.colDaysOfCover")}</th>
                      <th className="text-right px-4 py-3 font-medium">{t("Admin.Reorder.colSuggestedQty")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.items.map((row) => (
                      <tr key={row.variant_id} className="border-b border-border last:border-b-0 transition-colors duration-200 hover:bg-muted/60">
                        <td data-label="" className="px-4 py-3 font-medium text-foreground">{row.product_title}</td>
                        <td data-label={t("Admin.Reorder.colSku")} className="px-4 py-3 font-mono text-xs text-muted-foreground">{row.variant_sku}</td>
                        <td data-label={t("Admin.Reorder.colAvailable")} className="px-4 py-3 text-right">
                          <StockLevel tone={stockTone(row.available_quantity, true)}>{row.available_quantity !== null ? row.available_quantity : "—"}</StockLevel>
                        </td>
                        <td data-label={t("Admin.Reorder.colSold")} className="admin-col-secondary px-4 py-3 text-right tabular-nums text-muted-foreground">{row.units_sold_window}</td>
                        <td data-label={t("Admin.Reorder.colSalesCount")} className="admin-col-secondary px-4 py-3 text-right tabular-nums text-muted-foreground">{row.sales_count}</td>
                        <td data-label={t("Admin.Reorder.colVelocity")} className="admin-col-secondary px-4 py-3 text-right font-mono text-muted-foreground">{Number(row.velocity).toFixed(2)}</td>
                        <td data-label={t("Admin.Reorder.colDaysOfCover")} className="px-4 py-3 text-right tabular-nums text-muted-foreground">{row.days_of_cover !== null ? row.days_of_cover : "—"}</td>
                        <td data-label={t("Admin.Reorder.colSuggestedQty")} className="px-4 py-3 text-right">
                          {row.has_enough_data ? (
                            <span className="text-lg font-semibold tabular-nums text-foreground">{row.suggested_qty ?? 0}</span>
                          ) : (
                            <span title={t("Admin.Reorder.insufficientDataTooltip")}>
                              <Badge variant="outline" className="border-transparent bg-warning/10 text-[11px] text-warning">
                                {t("Admin.Reorder.insufficientData")}
                              </Badge>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}

          <div className="space-y-1 px-1 text-xs text-muted-foreground">
            <p>{t("Admin.Reorder.onOrderFootnote")}</p>
            <p>{t("Admin.Reorder.formulaFootnote")}</p>
          </div>
        </div>
      )}
    </div>
  );
}
