import { useState, useCallback, useEffect } from "react";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Link, useLocation, useSearch } from "wouter";
import { Plus, FileText } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useAdminList, buildAdminListHref } from "@/lib/hooks/useAdminList";
import { Pagination } from "@/components/admin/Pagination";
import { SearchInput } from "@/components/admin/SearchInput";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { receiptErrorKey } from "@/lib/receipt-error";
import { NewReceiptModal } from "@/components/admin/NewReceiptModal";
import { formatDate } from "@/lib/format-date";
import { formatAzn } from "@/lib/format-money";

import { dButtonVariants } from "@/components/ui/button";
import { dChip } from "@/lib/design/d-classes";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { MobileRows } from "@/components/admin/MobileRows";
import { usePhoneLayout } from "@/lib/hooks/usePhoneLayout";
import type { Tone } from "@/lib/design/tones";
export interface ReceiptListItem {
  id: string;
  receipt_number: string;
  supplier_id: string | null;
  supplier_name: string | null;
  status: "draft" | "posted" | "reversed";
  posting_date: string;
  reference_note: string | null;
  note: string | null;
  /** Absent from an older API. */
  line_count?: number;
  total_quantity: number;
  total_cost?: number | null;
  additional_costs?: number;
  created_at: string;
}

const PAGE_SIZE = 25;

// #943 A5: a draft waits on someone (amber), posted is done (green), reversed is undone (red).
const RECEIPT_TONE: Record<string, Tone> = { draft: "warning", posted: "success" };
const RECEIPT_LABEL: Record<string, string> = { draft: "Admin.Receipts.draftBadge", posted: "Admin.Receipts.postedBadge" };

function ReceiptStatus({ t, status }: { t: (key: string) => string; status: string }) {
  return <Badge variant={RECEIPT_TONE[status] ?? "danger"}>{t(RECEIPT_LABEL[status] ?? "Admin.Receipts.reversedBadge")}</Badge>;
}

/** "12 sətir, cəmi miqdar 340"; a list row does not know the units. */
function goodsOf(t: (key: string) => string, { line_count: lines, total_quantity: quantity }: ReceiptListItem): string {
  if (!quantity) return "—";
  if (lines === undefined) return String(quantity);
  return t("Admin.Receipts.confirmCountMixed").replace("{lines}", String(lines)).replace("{quantity}", String(quantity));
}

export default function ReceiptsPage() {
  const { t } = useI18n();
  const [, setLocation] = useLocation();
  const rawSearch = useSearch();
  const { can } = useAdminRole();

  const [statusFilter, setStatusFilter] = useState<"all" | "draft" | "posted" | "reversed">("all");
  const [modalOpen, setModalOpen] = useState(false);
  const canCreate = can("stock.manage");
  const seesCost = can("money.view");
  const phone = usePhoneLayout();

  // "Yeni qəbz" elsewhere in the admin comes here with ?new=1. It leaves the address at once: a reload or "Back" must
  // not open the form again.
  const opensForm = canCreate && new URLSearchParams(rawSearch).get("new") === "1";
  useEffect(() => {
    if (!opensForm) return;
    setModalOpen(true);
    const rest = new URLSearchParams(rawSearch);
    rest.delete("new");
    setLocation(buildAdminListHref("/admin/receipts", rest.toString(), {}), { replace: true });
  }, [opensForm, rawSearch, setLocation]);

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
  const errorMsg = listError ? t(receiptErrorKey(listError, "Admin.Receipts.listFailed")) : null;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <AdminPageHeader
        title={t("Admin.Receipts.title")}
        subtitle={t("Admin.Receipts.subtitle")}
        actions={canCreate && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className={dButtonVariants()}
          >
            <Plus size={16} />
            {t("Admin.Receipts.newReceipt")}
          </button>
        )}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {(["all", "draft", "posted", "reversed"] as const).map((s) => (
            <button
              type="button"
              key={s}
              aria-pressed={statusFilter === s}
              onClick={() => setStatusFilter(s)}
              className={dChip(statusFilter === s)}
            >
              {s === "all" ? t("Admin.Receipts.statusAll") : t(`Admin.Receipts.${s}`)}
            </button>
          ))}
        </div>
        <SearchInput value={searchInput} onChange={setSearchInput} debounceMs={0} placeholder={t("Admin.Receipts.searchList")} />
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
        <EmptyState variant="muted" message={t("Admin.Receipts.empty")} />
      ) : phone ? (
        <MobileRows
          rows={receipts}
          getRowKey={(r) => r.id}
          label={t("Admin.Receipts.title")}
          render={(r) => ({
            title: r.receipt_number,
            href: `/admin/receipts/${r.id}`,
            amount: seesCost ? formatAzn(r.total_cost) : undefined,
            aside: <ReceiptStatus t={t} status={r.status} />,
            meta: [r.supplier_name, r.reference_note, formatDate(r.posting_date), r.total_quantity ? goodsOf(t, r) : null],
            struck: r.status === "reversed",
          })}
        />
      ) : (
        <div className="border border-border rounded-xl overflow-hidden bg-card">
          <div tabIndex={0} role="region" aria-label={t("Admin.Receipts.title")} className="overflow-x-auto">
            <table className="admin-cards w-full text-left text-sm">
              <thead className="border-b border-border text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">{t("Admin.Receipts.receiptNumber")}</th>
                  <th className="px-4 py-3">{t("Admin.Receipts.reference")}</th>
                  <th className="px-4 py-3">{t("Admin.Receipts.supplier")}</th>
                  <th className="px-4 py-3">{t("Admin.Receipts.postingDate")}</th>
                  <th className="px-4 py-3">{t("Admin.Receipts.confirmGoods")}</th>
                  {seesCost && <th className="px-4 py-3 text-right">{t("Admin.Receipts.confirmAmount")}</th>}
                  <th className="px-4 py-3">{t("Admin.Receipts.status")}</th>
                  <th className="px-4 py-3 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {receipts.map((r) => {
                  return (
                    <tr
                      key={r.id}
                      onClick={() => setLocation(`/admin/receipts/${r.id}`)}
                      className="hover:bg-muted/30 cursor-pointer transition"
                    >
                      <td data-label={t("Admin.Receipts.receiptNumber")} className="px-4 py-3 font-mono font-medium text-foreground whitespace-nowrap">
                        {r.receipt_number}
                      </td>
                      <td data-label={t("Admin.Receipts.reference")} className="px-4 py-3 font-mono text-foreground break-words">{r.reference_note ?? "—"}</td>
                      <td data-label={t("Admin.Receipts.supplier")} className="px-4 py-3 text-muted-foreground">{r.supplier_name ?? "—"}</td>
                      <td data-label={t("Admin.Receipts.postingDate")} className="px-4 py-3 text-xs font-mono text-muted-foreground">
                        {formatDate(r.posting_date)}
                      </td>
                      <td data-label={t("Admin.Receipts.confirmGoods")} className="px-4 py-3 text-muted-foreground tabular">{goodsOf(t, r)}</td>
                      {seesCost && (
                        <td data-label={t("Admin.Receipts.confirmAmount")} className="px-4 py-3 text-right font-medium text-foreground tabular whitespace-nowrap">
                          {formatAzn(r.total_cost)}
                        </td>
                      )}
                      <td data-label={t("Admin.Receipts.status")} className="px-4 py-3">
                        <ReceiptStatus t={t} status={r.status} />
                      </td>
                      <td data-label="" className="px-4 py-3 text-right">
                        <Link
                          href={`/admin/receipts/${r.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="text-xs text-foreground underline-offset-2 hover:underline inline-flex items-center gap-1"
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
        seesCost={seesCost}
        onClose={() => setModalOpen(false)}
        onCreated={(id) => setLocation(`/admin/receipts/${id}`)}
      />
    </div>
  );
}
