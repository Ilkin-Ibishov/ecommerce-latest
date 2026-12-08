import { useState, useCallback } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { Plus, Truck, FileText } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useAdminList, buildAdminListHref } from "@/lib/hooks/useAdminList";
import { Pagination } from "@/components/admin/Pagination";
import { SearchInput } from "@/components/admin/SearchInput";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { NewReceiptModal } from "@/components/admin/NewReceiptModal";
import { formatDate } from "@/lib/format-date";

export interface ReceiptListItem {
  id: string;
  receipt_number: string;
  supplier_id: string | null;
  supplier_name: string | null;
  status: "draft" | "posted" | "reversed";
  posting_date: string;
  reference_note: string | null;
  note: string | null;
  total_quantity: number;
  total_cost?: number | null;
  additional_costs?: number;
  created_at: string;
}

const PAGE_SIZE = 25;

export default function ReceiptsPage() {
  const { t } = useI18n();
  const [, setLocation] = useLocation();
  const rawSearch = useSearch();
  const { isAdmin } = useAdminRole();

  const [statusFilter, setStatusFilter] = useState<"all" | "draft" | "posted" | "reversed">("all");
  const [modalOpen, setModalOpen] = useState(false);

  const fetcher = useCallback(
    async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
      const ps = new URLSearchParams({
        limit: String(args.limit),
        offset: String(args.offset),
      });
      if (statusFilter !== "all") ps.set("status", statusFilter);
      if (args.search.trim()) ps.set("q", args.search.trim());
      const data = await adminJson<ReceiptListItem[] | { items?: ReceiptListItem[]; total?: number }>(
        `${apiUrl("/admin/receipts")}?${ps.toString()}`,
        { signal: args.signal },
      );
      if (Array.isArray(data)) {
        return { rows: data, count: data.length };
      }
      return {
        rows: Array.isArray(data?.items) ? data.items : [],
        count: typeof data?.total === "number" ? data.total : 0,
      };
    },
    [statusFilter],
  );

  const {
    rows: receipts,
    loading,
    error: listError,
    refetch: fetchReceipts,
    page,
    totalPages,
    searchInput,
    setSearchInput,
  } = useAdminList<ReceiptListItem>({
    fetcher,
    basePath: "/admin/receipts",
    pageSize: PAGE_SIZE,
    deps: [statusFilter],
  });
  const errorMsg = listError?.message ?? null;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <Truck size={24} className="text-primary" />
            {t("Admin.Receipts.title")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("Admin.Receipts.subtitle")}</p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition"
        >
          <Plus size={16} />
          {t("Admin.Receipts.newReceipt")}
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 border border-border rounded-lg p-1 bg-muted/20 w-fit">
          {(["all", "draft", "posted", "reversed"] as const).map((s) => (
            <button
              type="button"
              key={s}
              aria-pressed={statusFilter === s}
              onClick={() => setStatusFilter(s)}
              className={`px-3 py-1 text-xs rounded-md font-medium transition ${
                statusFilter === s
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {s === "all" ? t("Admin.Receipts.statusAll") : t(`Admin.Receipts.${s}`)}
            </button>
          ))}
        </div>
        <SearchInput value={searchInput} onChange={setSearchInput} debounceMs={0} />
      </div>

      {loading ? (
        <div className="text-center py-12 text-sm text-muted-foreground">{t("Admin.Common.loading")}</div>
      ) : errorMsg ? (
        <div
          role="alert"
          aria-live="polite"
          className="bg-destructive/10 border border-destructive/30 text-destructive rounded-xl px-5 py-4 flex items-center justify-between gap-4 flex-wrap"
        >
          <div className="space-y-0.5">
            <p className="text-sm font-semibold">{t("Admin.Common.error")}</p>
            <p className="text-xs opacity-90">{errorMsg}</p>
          </div>
          <button
            type="button"
            onClick={() => void fetchReceipts()}
            className="px-3 py-1.5 rounded-lg border border-destructive/40 bg-background text-foreground text-xs font-medium hover:bg-muted transition"
          >
            {t("Admin.Common.retry")}
          </button>
        </div>
      ) : receipts.length === 0 ? (
        <div className="text-center py-12 border border-dashed border-border rounded-xl text-sm text-muted-foreground">
          {t("Admin.Receipts.empty")}
        </div>
      ) : (
        <div className="border border-border rounded-xl overflow-hidden bg-card">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/40 border-b border-border text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">{t("Admin.Receipts.receiptNumber")}</th>
                  <th className="px-4 py-3">{t("Admin.Receipts.supplier")}</th>
                  <th className="px-4 py-3">{t("Admin.Receipts.postingDate")}</th>
                  <th className="px-4 py-3">{t("Admin.Receipts.status")}</th>
                  <th className="px-4 py-3 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {receipts.map((r) => {
                  const isDraft = r.status === "draft";
                  const isPosted = r.status === "posted";
                  return (
                    <tr
                      key={r.id}
                      onClick={() => setLocation(`/admin/receipts/${r.id}`)}
                      className="hover:bg-muted/30 cursor-pointer transition"
                    >
                      <td className="px-4 py-3 font-mono font-medium text-foreground">
                        {r.receipt_number}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{r.supplier_name ?? "—"}</td>
                      <td className="px-4 py-3 text-xs font-mono text-muted-foreground">
                        {formatDate(r.posting_date)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block px-2 py-0.5 text-[11px] font-medium rounded-full ${
                            isDraft
                              ? "bg-amber-500/10 text-amber-600"
                              : isPosted
                                ? "bg-emerald-500/10 text-emerald-600"
                                : "bg-destructive/10 text-destructive"
                          }`}
                        >
                          {isDraft
                            ? t("Admin.Receipts.draftBadge")
                            : isPosted
                              ? t("Admin.Receipts.postedBadge")
                              : t("Admin.Receipts.reversedBadge")}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={`/admin/receipts/${r.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="text-xs text-primary hover:underline inline-flex items-center gap-1"
                        >
                          <FileText size={13} /> {t("Admin.Receipts.view")}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Pagination
        page={page}
        totalPages={totalPages}
        buildHref={(p) => buildAdminListHref("/admin/receipts", rawSearch, { page: p })}
      />

      <NewReceiptModal
        open={modalOpen}
        isAdmin={isAdmin}
        onClose={() => setModalOpen(false)}
        onCreated={(id) => setLocation(`/admin/receipts/${id}`)}
      />
    </div>
  );
}
