import { useState, useCallback } from "react";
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
  const { isAdmin } = useAdminRole();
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
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <ClipboardCheck size={24} className="text-primary" />
            {t("Admin.Stocktakes.title")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("Admin.Stocktakes.subtitle")}</p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:opacity-90 shadow-sm"
        >
          <Plus size={18} />
          {t("Admin.Stocktakes.newCount")}
        </button>
      </div>

      {actionError && (
        <div role="alert" aria-live="polite" className="p-3 text-sm text-destructive bg-destructive/10 rounded-lg">
          {actionError}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex gap-2">
          {(["all", "draft", "posted", "cancelled"] as const).map((s) => (
            <button
              type="button"
              key={s}
              aria-pressed={statusFilter === s}
              onClick={() => setStatusFilter(s)}
              className={`px-3.5 py-1.5 rounded-lg text-sm font-medium transition ${
                statusFilter === s
                  ? "bg-primary text-primary-foreground font-semibold shadow-sm"
                  : "text-muted-foreground hover:bg-muted"
              }`}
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
            onClick={() => void fetchStocktakes()}
            className="px-3 py-1.5 rounded-lg border border-destructive/40 bg-background text-foreground text-xs font-medium hover:bg-muted transition"
          >
            {t("Admin.Common.retry")}
          </button>
        </div>
      ) : stocktakes.length === 0 ? (
        <div className="p-12 text-center bg-card border border-border rounded-xl">
          <ClipboardCheck size={36} className="mx-auto text-muted-foreground/50 mb-3" />
          <p className="text-foreground font-medium">{t("Admin.Stocktakes.empty")}</p>
          <p className="text-xs text-muted-foreground mt-1">{t("Admin.Stocktakes.startFirst")}</p>
        </div>
      ) : (
        <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
          <table className="w-full text-left text-sm">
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
                  <td className="px-5 py-4 font-mono text-xs font-semibold text-foreground">
                    {st.stocktake_number}
                  </td>
                  <td className="px-5 py-4 font-medium text-foreground">
                    <div className="flex items-center gap-2">
                      <span>{st.title}</span>
                      {st.is_opening_count && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                          <Sparkles size={11} />
                          {t("Admin.Stocktakes.openingCount")}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-5 py-4">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold ${
                        st.status === "posted"
                          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                          : st.status === "draft"
                            ? "bg-blue-500/10 text-blue-600 dark:text-blue-400"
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
                  <td className="px-5 py-4 text-muted-foreground">{t("Admin.Stocktakes.linesCount").replace("{count}", String(st.total_lines))}</td>
                  <td className="px-5 py-4 text-xs text-muted-foreground">
                    {formatDate(st.posting_date || st.created_at)}
                  </td>
                  <td className="px-5 py-4 text-right space-x-2">
                    {st.status === "draft" && (
                      <Link
                        href={`/admin/stocktakes/${st.id}/count`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary text-primary-foreground hover:opacity-90"
                      >
                        {t("Admin.Stocktakes.countAction")}
                      </Link>
                    )}
                    {isAdmin && (
                      <Link
                        href={`/admin/stocktakes/${st.id}/review`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-input bg-background hover:bg-muted text-foreground"
                      >
                        {st.status === "draft"
                          ? t("Admin.Stocktakes.reviewAction")
                          : t("Admin.Stocktakes.viewReport")}
                      </Link>
                    )}
                    {isAdmin && st.status === "draft" && (
                      <button
                        type="button"
                        onClick={() => handleDiscardDraft(st)}
                        title={t("Admin.Common.delete")}
                        aria-label={`${t("Admin.Common.delete")} ${st.stocktake_number}`}
                        className="inline-flex items-center p-1.5 rounded-lg border border-destructive/30 text-destructive hover:bg-destructive/10 transition align-middle"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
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
        isAdmin={isAdmin}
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
