import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminFetch, adminJson, AdminApiError } from "@/lib/admin-fetch";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useI18n } from "@/lib/i18n/context";
import { SellPageHeader } from "@/components/admin/sell-ui/SellPageHeader";
import { SlidingTabs } from "@/components/admin/sell-ui/SlidingTabs";
import { StatusBadge, type StatusTone } from "@/components/admin/sell-ui/StatusBadge";
import { useAdminList, buildAdminListHref } from "@/lib/hooks/useAdminList";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { Pagination } from "@/components/admin/Pagination";
import { SearchInput } from "@/components/admin/SearchInput";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { formatDateTime } from "@/lib/format-date";
import { APPROVAL_REASON_KEYS } from "@/components/admin/counter/types";

interface Sale {
  id: string;
  sale_number: number;
  posting_date: string;
  payment_method: string;
  total_amount: number;
  status: "posted" | "needs_owner" | "voided";
  needs_owner_reason: string | null;
  approval_reasons?: string[] | null; // S6: why a seller's sale waits for the owner
  total_mismatch?: boolean;
  cashier?: { full_name: string | null } | null;
}
interface FlaggedLine {
  sale_id: string; line_no: number; quantity: number; list_unit_price: number; charged_unit_price: number;
  price_mismatch: boolean; reservation_override: boolean; posted_after_count: boolean;
  counter_sales: { sale_number: number; posting_date: string; status: string } | null;
}

const PAGE_SIZE = 25;
const SALE_TONE: Record<Sale["status"], StatusTone> = { posted: "success", needs_owner: "warning", voided: "neutral" };

export default function CounterSalesPage() {
  const { t, locale } = useI18n();
  const { isAdmin: isOwner } = useAdminRole();
  const tRef = useRef(t);
  tRef.current = t;
  const rawSearch = useSearch();
  const [, navigate] = useLocation();
  const searchParams = new URLSearchParams(rawSearch);
  const fromDate = searchParams.get("from") ?? "";
  const toDate = searchParams.get("to") ?? "";

  const [tab, setTab] = useState<"all" | "flagged">("all");
  const [flagged, setFlagged] = useState<{ lines: FlaggedLine[]; sales: Sale[] }>({ lines: [], sales: [] });
  const [flaggedLoading, setFlaggedLoading] = useState(false);
  const [flaggedError, setFlaggedError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  // Accessible void confirmation dialog state
  const [voidTarget, setVoidTarget] = useState<Sale | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidError, setVoidError] = useState<string | null>(null);
  const voidDialogRef = useRef<HTMLDialogElement>(null);
  const voidTitleId = useId();
  const voidReasonId = useId();

  const getStatusText = (status: Sale["status"]) => {
    switch (status) {
      case "posted": return t("Admin.Counter.statusPosted");
      case "needs_owner": return t("Admin.Counter.statusNeedsOwner");
      case "voided": return t("Admin.Counter.statusVoided");
    }
  };

  const salesFetcher = useCallback(
    async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
      const ps = new URLSearchParams({
        limit: String(args.limit),
        offset: String(args.offset),
      });
      if (args.search.trim()) ps.set("q", args.search.trim());
      if (fromDate) ps.set("from", fromDate);
      if (toDate) ps.set("to", toDate);
      const salesRes = await adminFetch(`${apiUrl("/admin/counter/sales")}?${ps.toString()}`, {
        signal: args.signal,
      });
      if (!salesRes.ok) {
        const j: { error?: string } = await salesRes.json().catch(() => ({}));
        throw new Error(j.error ?? tRef.current("Admin.Common.error"));
      }
      const salesData = await salesRes.json();
      if (Array.isArray(salesData)) {
        return { rows: salesData as Sale[], count: salesData.length };
      }
      return {
        rows: (salesData?.items ?? []) as Sale[],
        count: typeof salesData?.total === "number" ? salesData.total : 0,
      };
    },
    [fromDate, toDate],
  );

  const {
    rows: sales,
    loading: salesLoading,
    error: salesError,
    refetch: refetchSales,
    page,
    totalPages,
    searchInput,
    setSearchInput,
  } = useAdminList<Sale>({
    fetcher: salesFetcher,
    basePath: "/admin/counter/sales",
    pageSize: PAGE_SIZE,
    deps: [fromDate, toDate],
  });

  const loadFlagged = useCallback(async () => {
    if (!isOwner) return;
    setFlaggedLoading(true);
    setFlaggedError(null);
    try {
      const flaggedRes = await adminFetch(apiUrl("/admin/counter/flagged"));
      if (!flaggedRes.ok) {
        const j: { error?: string } = await flaggedRes.json().catch(() => ({}));
        throw new Error(j.error ?? tRef.current("Admin.Common.error"));
      }
      const flaggedData = (await flaggedRes.json()) as { lines?: FlaggedLine[]; sales?: Sale[] };
      setFlagged({
        lines: Array.isArray(flaggedData.lines) ? flaggedData.lines : [],
        sales: Array.isArray(flaggedData.sales) ? flaggedData.sales : [],
      });
    } catch (e) {
      setFlaggedError(e instanceof Error && e.message ? e.message : tRef.current("Admin.Common.networkError"));
    } finally {
      setFlaggedLoading(false);
    }
  }, [isOwner]);

  useEffect(() => { void loadFlagged(); }, [loadFlagged]);

  const reloadAll = useCallback(async () => {
    refetchSales();
    await loadFlagged();
  }, [refetchSales, loadFlagged]);

  useEffect(() => {
    const dialog = voidDialogRef.current;
    if (!dialog) return;
    if (voidTarget) {
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }
    } else if (dialog.open) {
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    }
  }, [voidTarget]);

  const act = async (saleId: string, path: string, body?: object, onError: (msg: string) => void = setMessage): Promise<boolean> => {
    if (pendingId) return false;
    setPendingId(saleId);
    setMessage(null);
    try {
      await adminJson<Sale>(apiUrl(path), { method: "POST", body: JSON.stringify(body ?? {}) });
      await reloadAll();
      return true;
    } catch (e) {
      // ST079: a posted sale is voided only on its Asia/Baku day; later it is undone by a return (S4 AC 15).
      const msg = e instanceof AdminApiError && e.code === "ST079" ? t("Admin.Counter.voidDayClosed")
        : e instanceof AdminApiError && e.code === "ST087" ? t("Admin.Counter.voidWouldOverpayDebt")
        : e instanceof AdminApiError && e.code === "ST169" ? t("Admin.Returns.err_ST169")
        : e instanceof AdminApiError && e.code === "ST001" ? t("Admin.Counter.outOfStock")
        : e instanceof AdminApiError && e.code === "ST091" ? t("Admin.Counter.debtTurnedOff")
        : e instanceof Error && e.message ? e.message : t("Admin.Common.error");
      onError(msg);
      return false;
    } finally {
      setPendingId(null);
    }
  };

  const openVoidDialog = (s: Sale) => {
    if (pendingId) return;
    setVoidTarget(s);
    setVoidReason("");
    setVoidError(null);
  };

  const closeVoidDialog = () => {
    if (pendingId) return;
    setVoidTarget(null);
    setVoidReason("");
    setVoidError(null);
  };

  const handleConfirmVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTarget || pendingId) return;
    const trimmed = voidReason.trim();
    if (!trimmed) {
      setVoidError(t("Admin.Counter.voidPrompt").replace("{saleNumber}", String(voidTarget.sale_number)));
      return;
    }
    setVoidError(null);
    const ok = await act(voidTarget.id, `/admin/counter/sales/${voidTarget.id}/void`, { reason: trimmed }, setVoidError);
    if (ok) {
      setVoidTarget(null);
      setVoidReason("");
    }
  };

  const columns: Column<Sale>[] = [
    {
      key: "sale_number",
      header: "№",
      cell: (s) => (
        <Link href={`/admin/counter/receipt/${s.id}`} className="d-link tabular font-semibold text-ink">
          #{s.sale_number}
        </Link>
      ),
    },
    {
      key: "posting_date",
      header: t("Admin.Counter.colDate"),
      className: "text-muted-foreground",
      cell: (s) => formatDateTime(s.posting_date),
    },
    {
      key: "cashier",
      header: t("Admin.Counter.colCashier"),
      cell: (s) => s.cashier?.full_name ?? "—",
    },
    {
      key: "total_amount",
      header: t("Admin.Counter.colAmount"),
      align: "right",
      className: "font-semibold tabular-nums text-ink whitespace-nowrap",
      cell: (s) => `${Number(s.total_amount).toFixed(2)} AZN`,
    },
    {
      key: "status",
      header: t("Admin.Counter.colStatus"),
      cell: (s) => (
        <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <StatusBadge tone={SALE_TONE[s.status] ?? "neutral"}>{getStatusText(s.status)}</StatusBadge>
          {s.total_mismatch && <span className="text-xs text-warning">{t("Admin.Counter.amountMismatch")}</span>}
          {s.status === "needs_owner" && s.approval_reasons?.length
            ? <span className="text-xs text-muted-foreground">{s.approval_reasons.map((r) => t(APPROVAL_REASON_KEYS[r] ?? r)).join(", ")}</span>
            : null}
        </span>
      ),
    },
    {
      key: "actions",
      header: t("Admin.Counter.colActions"),
      align: "right" as const,
      className: "whitespace-nowrap",
      cell: (s: Sale) => (
        <>
          {/* S11: a posted sale is undone by a return, unit by unit. */}
          {s.status === "posted" && (
            <Link href={`/admin/returns/new?sale=${s.sale_number}`} className="inline-flex min-h-9 items-center rounded-[8px] px-2 text-sm font-medium underline-offset-2 hover:underline disabled:opacity-50 disabled:cursor-not-allowed text-ink">{t("Admin.Returns.returnAction")}</Link>
          )}
          {isOwner && s.status === "needs_owner" && (
            <button
              type="button"
              disabled={pendingId !== null}
              onClick={() => void act(s.id, `/admin/counter/sales/${s.id}/post-pending`)}
              className="inline-flex min-h-9 items-center rounded-[8px] px-2 text-sm font-medium underline-offset-2 hover:underline disabled:opacity-50 disabled:cursor-not-allowed text-ink"
            >
              {t(s.needs_owner_reason === "approval" ? "Admin.Counter.approveSale" : "Admin.Counter.postPendingStock")}
            </button>
          )}
          {isOwner && s.status !== "voided" && (
            <button
              type="button"
              disabled={pendingId !== null}
              onClick={() => openVoidDialog(s)}
              className="inline-flex min-h-9 items-center rounded-[8px] px-2 text-sm font-medium underline-offset-2 hover:underline disabled:opacity-50 disabled:cursor-not-allowed text-destructive"
            >
              {t("Admin.Counter.voidSale")}
            </button>
          )}
          {/* S6 audit M2: a seller lists only their own sales, so a sale of theirs held for approval can be withdrawn. */}
          {!isOwner && s.status === "needs_owner" && s.needs_owner_reason === "approval" && (
            <button
              type="button"
              disabled={pendingId !== null}
              onClick={() => void act(s.id, `/admin/counter/sales/${s.id}/withdraw`)}
              className="inline-flex min-h-9 items-center rounded-[8px] px-2 text-sm font-medium underline-offset-2 hover:underline disabled:opacity-50 disabled:cursor-not-allowed text-destructive"
            >
              {t("Admin.Counter.withdrawSale")}
            </button>
          )}
        </>
      ),
    },
  ];

  const visibleRows = tab === "all" ? sales : flagged.sales;
  const activeLoading = tab === "all" ? salesLoading : flaggedLoading;
  const activeError = tab === "all" ? salesError : flaggedError;
  const colSpan = columns.length;

  const updateDateFilter = (nextFrom: string, nextTo: string) => {
    const ps = new URLSearchParams(rawSearch);
    ps.delete("page");
    if (nextFrom) ps.set("from", nextFrom);
    else ps.delete("from");
    if (nextTo) ps.set("to", nextTo);
    else ps.delete("to");
    const qs = ps.toString();
    navigate(`/admin/counter/sales${qs ? `?${qs}` : ""}`, { replace: true });
  };

  return (
    <div className="space-y-5 md:space-y-6">
      <SellPageHeader
        back={{ href: "/admin/counter", label: t("Admin.Counter.backToCounter") }}
        title={t("Admin.Counter.salesTitle")}
        subtitle={t("Admin.SellUi.salesSubtitle")}
      />
      {isOwner && (
        <SlidingTabs
          asTabs
          ariaLabel={t("Admin.Counter.salesTitle")}
          active={tab}
          items={(["all", "flagged"] as const).map((tTab) => ({
            key: tTab,
            label: tTab === "all" ? t("Admin.Counter.tabAll") : t("Admin.Counter.tabFlagged").replace("{count}", String(flagged.sales.length + flagged.lines.length)),
            onSelect: () => setTab(tTab),
          }))}
        />
      )}
      {tab === "all" && (
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <SearchInput value={searchInput} onChange={setSearchInput} debounceMs={0} placeholder="№" />
          <div className="flex items-center gap-2">
            <input
              type="date"
              aria-label={t("Admin.Orders.fromDate")}
              value={fromDate}
              onChange={(e) => updateDateFilter(e.target.value, toDate)}
              className="h-11 min-w-0 flex-1 rounded-[10px] border border-input bg-background px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring sm:flex-none md:h-10"
            />
            <span aria-hidden="true" className="text-subtle">–</span>
            <input
              type="date"
              aria-label={t("Admin.Orders.toDate")}
              value={toDate}
              onChange={(e) => updateDateFilter(fromDate, e.target.value)}
              className="h-11 min-w-0 flex-1 rounded-[10px] border border-input bg-background px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring sm:flex-none md:h-10"
            />
          </div>
        </div>
      )}
      {message && <p role="alert" className="d-fade rounded-[10px] bg-destructive/10 px-4 py-3 text-sm text-destructive">{message}</p>}
      <DataTable<Sale>
        columns={columns}
        rows={visibleRows}
        loading={activeLoading}
        error={activeError}
        onRetry={() => void reloadAll()}
        getRowKey={(s) => s.id}
        empty={<TableEmptyState colSpan={colSpan} message={t("Admin.Common.noResults")} />}
      />
      {tab === "all" && (
        <Pagination
          page={page}
          totalPages={totalPages}
          buildHref={(p) => buildAdminListHref("/admin/counter/sales", rawSearch, { page: p })}
        />
      )}
      {tab === "flagged" && flagged.lines.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4 md:p-6">
          <h2 className="mb-3 text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Counter.flaggedLinesTitle")}</h2>
          <ul className="divide-y divide-border text-sm">
            {flagged.lines.map((l) => (
              <li key={`${l.sale_id}-${l.line_no}`} className="py-2.5 text-text-2">
                <Link href={`/admin/counter/receipt/${l.sale_id}`} className="d-link tabular font-semibold text-ink">#{l.counter_sales?.sale_number}</Link>
                {" "}{t("Admin.Counter.linePrefix")} {l.line_no}:
                {l.price_mismatch && ` ${t("Admin.Counter.flagPriceMismatch").replace("{charged}", Number(l.charged_unit_price).toFixed(2)).replace("{list}", Number(l.list_unit_price).toFixed(2))}`}
                {l.reservation_override && ` ${t("Admin.Counter.flagReservationOverride")}`}
                {l.posted_after_count && ` ${t("Admin.Counter.flagPostedAfterCount")}`}
              </li>
            ))}
          </ul>
        </section>
      )}
      {voidTarget && (
        <dialog
          ref={voidDialogRef}
          aria-labelledby={voidTitleId}
          onCancel={(e) => {
            if (pendingId) e.preventDefault();
            else closeVoidDialog();
          }}
          className="m-auto p-0 bg-transparent border-0 max-w-sm w-[calc(100%-2rem)] overscroll-contain backdrop:bg-foreground/40 backdrop:overflow-hidden backdrop:overscroll-contain"
        >
          <form onSubmit={(e) => void handleConfirmVoid(e)} className="d-pop space-y-4 rounded-2xl bg-card p-6 shadow-lg motion-reduce:animate-none">
            <h1 id={voidTitleId} className="text-lg font-semibold tracking-[-0.01em] text-ink">
              {t("Admin.Counter.voidSale")} #{voidTarget.sale_number}
            </h1>
            <div className="space-y-1.5">
              <label htmlFor={voidReasonId} className="block text-sm text-muted-foreground">
                {t("Admin.Counter.voidPrompt").replace("{saleNumber}", String(voidTarget.sale_number))}
              </label>
              <input
                id={voidReasonId}
                type="text"
                value={voidReason}
                onChange={(e) => {
                  setVoidReason(e.target.value);
                  if (voidError) setVoidError(null);
                }}
                disabled={pendingId !== null}
                required
                className="h-11 w-full rounded-[10px] border border-input bg-background px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            {voidError && <p role="alert" className="text-xs text-destructive">{voidError}</p>}
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                autoFocus
                onClick={closeVoidDialog}
                disabled={pendingId !== null}
                className="d-press min-h-11 rounded-[10px] border border-input px-4 text-sm font-medium text-ink hover:bg-muted disabled:opacity-50"
              >
                {t("Admin.Common.cancel")}
              </button>
              <button
                type="submit"
                disabled={pendingId !== null || !voidReason.trim()}
                className="d-press min-h-11 rounded-[10px] bg-destructive px-4 text-sm font-semibold text-destructive-foreground hover:bg-destructive/90 disabled:opacity-50"
              >
                {pendingId === voidTarget.id ? t("Admin.Common.saving") : t("Admin.Counter.voidSale")}
              </button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}
