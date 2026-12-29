import { useState, useCallback } from "react";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Link, useLocation, useSearch } from "wouter";
import { ClipboardCheck, Plus, Sparkles, CheckCircle2, Clock, Ban, Trash2 } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useAdminList, buildAdminListHref } from "@/lib/hooks/useAdminList";
import { Pagination } from "@/components/admin/Pagination";
import { SearchInput } from "@/components/admin/SearchInput";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { NewStocktakeModal } from "@/components/admin/NewStocktakeModal";
import { formatDate } from "@/lib/format-date";
import { cn } from "@/lib/utils";

import { dButtonVariants } from "@/components/ui/button";
import { dChip } from "@/lib/design/d-classes";
import { Notice } from "@/components/ui/notice";
interface StocktakeItem {
  id: string;
  stocktake_number: string;
  title: string;
  status: "draft" | "posted" | "cancelled";
  is_opening_count: boolean;
  posting_date: string | null;
  created_at: string;
  total_lines: number;
}

interface StocktakeListResponse {
  stocktakes: StocktakeItem[];
  total?: number;
}

const PAGE_SIZE = 25;

export default function StocktakesPage() {
  const { t } = useI18n();
  const [, setLocation] = useLocation();
  const rawSearch = useSearch();
  const { can } = useAdminRole();
  // #541: posting, reviewing, deleting and opening counts need stock.adjust; counting stock.manage.
  const adjusts = can("stock.adjust");
  const { confirm, dialogProps } = useConfirm();

  const [actionError, setActionError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "draft" | "posted" | "cancelled">("all");
  const [modalOpen, setModalOpen] = useState(false);

  const fetcher = useCallback(
    async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
      const ps = new URLSearchParams({
        limit: String(args.limit),
        offset: String(args.offset),
      });
      if (statusFilter !== "all") ps.set("status", statusFilter);
      if (args.search.trim()) ps.set("q", args.search.trim());
      const data = await adminJson<StocktakeListResponse>(
        `${apiUrl("/admin/stocktakes")}?${ps.toString()}`,
        { signal: args.signal },
      );
      const list = Array.isArray(data?.stocktakes) ? data.stocktakes : [];
      return {
        rows: list,
        count: typeof data?.total === "number" ? data.total : list.length,
      };
    },
    [statusFilter],
  );

  const {
    rows: stocktakes,
    loading,
    error: listError,
    refetch: fetchStocktakes,
    page,
    totalPages,
    searchInput,
    setSearchInput,
  } = useAdminList<StocktakeItem>({
    fetcher,
    basePath: "/admin/stocktakes",
    pageSize: PAGE_SIZE,
    deps: [statusFilter],
  });
  const loadError = listError?.message ?? null;

  const handleDiscardDraft = (st: StocktakeItem) => {
    confirm({
      title: t("Admin.Common.delete"),
      message: t("Admin.Stocktakes.discardMessage").replace("{number}", st.stocktake_number).replace("{title}", st.title),
      destructive: true,
      onConfirm: async () => {
        try {
          setActionError(null);
          await adminJson<{ success: boolean }>(apiUrl(`/admin/stocktakes/${st.id}`), { method: "DELETE" });
          await fetchStocktakes();
        } catch (err: unknown) {
          setActionError(err instanceof Error ? err.message : t("Admin.Common.error"));
        }
      },
    });
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <AdminPageHeader
        title={t("Admin.Stocktakes.title")}
        subtitle={t("Admin.Stocktakes.subtitle")}
        actions={can("stock.manage") && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className={dButtonVariants()}
          >
            <Plus size={18} />
            {t("Admin.Stocktakes.newCount")}
          </button>
        )}
      />

      {actionError && (
        <Notice tone="danger">{actionError}</Notice>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {(["all", "draft", "posted", "cancelled"] as const).map((s) => (
            <button
              type="button"
              key={s}
              aria-pressed={statusFilter === s}
              onClick={() => setStatusFilter(s)}
              className={dChip(statusFilter === s)}
            >
              {s === "all" ? t("Admin.Stocktakes.statusAll") : t(`Admin.Stocktakes.${s}`)}
            </button>
          ))}
        </div>
        <SearchInput value={searchInput} onChange={setSearchInput} debounceMs={0} />
      </div>

      {loading ? (
        <div className="p-12 text-center text-muted-foreground">{t("Admin.Common.loading")}</div>
      ) : loadError ? (
        <Notice
          tone="danger"
          title={t("Admin.Common.error")}
          action={<button type="button" onClick={() => void fetchStocktakes()} className={dButtonVariants({ variant: "outline" })}>{t("Admin.Common.retry")}</button>}
        >
          {loadError}
        </Notice>
      ) : stocktakes.length === 0 ? (
        <div className="p-12 text-center rounded-2xl border border-border bg-card">
          <ClipboardCheck size={36} className="mx-auto text-muted-foreground/50 mb-3" />
          <p className="text-foreground font-medium">{t("Admin.Stocktakes.empty")}</p>
          <p className="text-xs text-muted-foreground mt-1">{t("Admin.Stocktakes.startFirst")}</p>
        </div>
      ) : (
        <div className="overflow-x-auto border-t border-border">
          <table className="admin-cards w-full text-left text-sm">
            <thead className="bg-muted/50 text-xs font-semibold text-muted-foreground border-b border-border uppercase tracking-wider">
              <tr>
                <th className="px-5 py-3.5">{t("Admin.Stocktakes.countNumber")}</th>
                <th className="px-5 py-3.5">{t("Admin.Stocktakes.colTitle")}</th>
                <th className="px-5 py-3.5">{t("Admin.Stocktakes.status")}</th>
                <th className="px-5 py-3.5">{t("Admin.Stocktakes.lines")}</th>
                <th className="px-5 py-3.5">{t("Admin.Stocktakes.date")}</th>
                <th className="px-5 py-3.5 text-right">{t("Admin.Stocktakes.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {stocktakes.map((st) => (
                <tr key={st.id} className="hover:bg-muted/30 transition">
                  <td data-label={t("Admin.Stocktakes.countNumber")} className="px-5 py-4 font-mono text-xs font-semibold text-foreground">
                    {st.stocktake_number}
                  </td>
                  <td data-label={t("Admin.Stocktakes.colTitle")} className="px-5 py-4 font-medium text-foreground">
                    <div className="flex flex-wrap items-center gap-2 max-md:justify-end">
                      <span>{st.title}</span>
                      {st.is_opening_count && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-warning/10 text-warning-text border border-warning/30">
                          <Sparkles size={11} />
                          {t("Admin.Stocktakes.openingCount")}
                        </span>
                      )}
                    </div>
                  </td>
                  <td data-label={t("Admin.Stocktakes.status")} className="px-5 py-4">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold ${
                        st.status === "posted"
                          ? "bg-success/10 text-success"
                          : st.status === "draft"
                            ? "bg-secondary text-foreground"
                            : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {st.status === "posted" ? (
                        <CheckCircle2 size={13} />
                      ) : st.status === "draft" ? (
                        <Clock size={13} />
                      ) : (
                        <Ban size={13} />
                      )}
                      {t(`Admin.Stocktakes.${st.status}`)}
                    </span>
                  </td>
                  <td data-label={t("Admin.Stocktakes.lines")} className="px-5 py-4 text-muted-foreground">{t("Admin.Stocktakes.linesCount").replace("{count}", String(st.total_lines))}</td>
                  <td data-label={t("Admin.Stocktakes.date")} className="px-5 py-4 text-xs text-muted-foreground">
                    {formatDate(st.posting_date || st.created_at)}
                  </td>
                  <td className="px-5 py-4 text-right">
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {st.status === "draft" && can("stock.manage") && (
                        <Link
                          href={`/admin/stocktakes/${st.id}/count`}
                          className={dButtonVariants()}
                        >
                          {t("Admin.Stocktakes.countAction")}
                        </Link>
                      )}
                      {adjusts && (
                        <Link
                          href={`/admin/stocktakes/${st.id}/review`}
                          className={cn(dButtonVariants({ variant: "outline" }))}
                        >
                          {st.status === "draft"
                            ? t("Admin.Stocktakes.reviewAction")
                            : t("Admin.Stocktakes.viewReport")}
                        </Link>
                      )}
                      {adjusts && st.status === "draft" && (
                        <button
                          type="button"
                          onClick={() => handleDiscardDraft(st)}
                          title={t("Admin.Common.delete")}
                          aria-label={`${t("Admin.Common.delete")} ${st.stocktake_number}`}
                          className="inline-flex items-center justify-center p-1.5 max-md:min-w-10 rounded-lg border border-destructive/30 text-destructive hover:bg-destructive/10 transition align-middle"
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
      )}

      <Pagination
        page={page}
        totalPages={totalPages}
        buildHref={(p) => buildAdminListHref("/admin/stocktakes", rawSearch, { page: p })}
      />

      <NewStocktakeModal
        open={modalOpen}
        canOpeningCount={adjusts}
        onClose={() => setModalOpen(false)}
        onCreated={(id) => {
          setModalOpen(false);
          setLocation(`/admin/stocktakes/${id}/count`);
        }}
      />

      <ConfirmDialog
        {...dialogProps}
        confirmLabel={t("Admin.Common.delete")}
        cancelLabel={t("Admin.Common.cancel")}
      />
    </div>
  );
}
