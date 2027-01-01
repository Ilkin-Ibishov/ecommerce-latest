import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminFetch, adminJson, AdminApiError } from "@/lib/admin-fetch";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useI18n } from "@/lib/i18n/context";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { UnderlineTabs } from "@/components/ui/underline-tabs";
import { Badge } from "@/components/ui/badge";
import type { Tone } from "@/lib/design/tones";
import { useAdminList, buildAdminListHref } from "@/lib/hooks/useAdminList";
import { DataTable, type Column } from "@/components/admin/DataTable";
import type { MobileRow } from "@/components/admin/MobileRows";
import type { RowAction } from "@/components/admin/RowActionsSheet";
import { Money } from "@/components/ui/money";
import { dButtonVariants } from "@/components/ui/button";
import { Pagination } from "@/components/admin/Pagination";
import { SearchInput } from "@/components/admin/SearchInput";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { formatDateTime } from "@/lib/format-date";
import { SaleNotes, type NotedSale } from "@/components/admin/counter/SaleNotes";
import { APPROVAL_REASON_KEYS } from "@/components/admin/counter/types";

interface Sale extends NotedSale {
  id: string;
  sale_number: number;
  posting_date: string;
  payment_method: string;
  total_amount: number;
  status: "posted" | "needs_owner" | "voided";
  needs_owner_reason: string | null;
  approval_reasons?: string[] | null; // S6: why a seller's sale waits for the owner
  cashier?: { full_name: string | null } | null;
}

const PAGE_SIZE = 25;
const PENDING_LIMIT = 200; // the API's largest page; the tab shows the real total
const SALE_TONE: Record<Sale["status"], Tone> = { posted: "success", needs_owner: "warning", voided: "neutral" };

const waitingReasons = (s: Sale) => (s.needs_owner_reason === "on_hand" ? ["on_hand"] : s.approval_reasons ?? []);

export default function CounterSalesPage() {
  const { t } = useI18n();
  const { can, allows } = useAdminRole();
  // #541 (§10.2): approving a held sale needs discounts.override, voiding refunds.approve; the creator withdraws.
  const approves = can("discounts.override");
  const tRef = useRef(t);
  tRef.current = t;
  const rawSearch = useSearch();
  const [, navigate] = useLocation();
  const searchParams = new URLSearchParams(rawSearch);
  const fromDate = searchParams.get("from") ?? "";
  const toDate = searchParams.get("to") ?? "";

  const [chosenTab, setTab] = useState<"all" | "pending">("all");
  const [pending, setPending] = useState<{ rows: Sale[]; total: number }>({ rows: [], total: 0 });
  const [pendingLoading, setPendingLoading] = useState(false);
  const [pendingError, setPendingError] = useState<string | null>(null);
  // The waiting tab exists only while a sale waits (or while we could not find out), so it never opens empty.
  const showTabs = approves && (pending.total > 0 || pendingError !== null);
  const tab = showTabs ? chosenTab : "all";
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

  const loadPending = useCallback(async () => {
    if (!approves) return;
    setPendingLoading(true);
    try {
      const res = await adminFetch(`${apiUrl("/admin/counter/sales")}?status=needs_owner&limit=${PENDING_LIMIT}`);
      const body: { items?: Sale[]; total?: number; error?: string } = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? tRef.current("Admin.Common.error"));
      const rows = body.items ?? [];
      const total = body.total ?? rows.length;
      setPending({ rows, total });
      setPendingError(null);
      // Otherwise the next sale held for approval would pull the owner back to a tab they did not open.
      if (total === 0) setTab("all");
    } catch (e) {
      setPendingError(e instanceof Error && e.message ? e.message : tRef.current("Admin.Common.networkError"));
    } finally {
      setPendingLoading(false);
    }
  }, [approves]);

  useEffect(() => { void loadPending(); }, [loadPending]);

  const reloadAll = useCallback(async () => {
    refetchSales();
    await loadPending();
  }, [refetchSales, loadPending]);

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
        <div className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1 max-md:justify-end">
          <Badge variant={SALE_TONE[s.status] ?? "neutral"}>{getStatusText(s.status)}</Badge>
          {s.status === "needs_owner" && waitingReasons(s).length > 0 && (
            <span className="text-xs text-muted-foreground">{waitingReasons(s).map((r) => t(APPROVAL_REASON_KEYS[r] ?? r)).join(", ")}</span>
          )}
          <SaleNotes sale={s} />
        </div>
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
          {s.status === "posted" && allows("orders.manage|counter.manage") && (
            <Link href={`/admin/returns/new?sale=${s.sale_number}`} className="inline-flex min-h-9 items-center rounded-[8px] px-2 text-sm font-medium underline-offset-2 hover:underline disabled:opacity-50 disabled:cursor-not-allowed text-ink">{t("Admin.Returns.returnAction")}</Link>
          )}
          {approves && s.status === "needs_owner" && (
            <button
              type="button"
              disabled={pendingId !== null}
              onClick={() => void act(s.id, `/admin/counter/sales/${s.id}/post-pending`)}
              className="inline-flex min-h-9 items-center rounded-[8px] px-2 text-sm font-medium underline-offset-2 hover:underline disabled:opacity-50 disabled:cursor-not-allowed text-ink"
            >
              {t(s.needs_owner_reason === "approval" ? "Admin.Counter.approveSale" : "Admin.Counter.postPendingStock")}
            </button>
          )}
          {can("refunds.approve") && s.status !== "voided" && (
            <button
              type="button"
              disabled={pendingId !== null}
              onClick={() => openVoidDialog(s)}
              className="inline-flex min-h-9 items-center rounded-[8px] px-2 text-sm font-medium underline-offset-2 hover:underline disabled:opacity-50 disabled:cursor-not-allowed text-destructive"
            >
              {t("Admin.Counter.voidSale")}
            </button>
          )}
          {/* S6 audit M2: without money.view a seller lists only their own sales, so a sale of theirs held for approval
              can be withdrawn (POST …/withdraw: counter.manage; the API checks the creator). */}
          {!approves && can("counter.manage") && s.status === "needs_owner" && s.needs_owner_reason === "approval" && (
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

  // #943 A1: a sale on a phone: number, when and who on two lines; approving is the one button, the rest sit behind "⋯".
  const saleMobileRow = (s: Sale): MobileRow => {
    const busy = pendingId !== null;
    const reasons = s.status === "needs_owner" ? waitingReasons(s).map((r) => t(APPROVAL_REASON_KEYS[r] ?? r)).join(", ") : null;
    const actions: RowAction[] = [];
    if (s.status === "posted" && allows("orders.manage|counter.manage")) {
      actions.push({ label: t("Admin.Returns.returnAction"), onSelect: () => navigate(`/admin/returns/new?sale=${s.sale_number}`) });
    }
    if (can("refunds.approve") && s.status !== "voided") {
      actions.push({ label: t("Admin.Counter.voidSale"), onSelect: () => openVoidDialog(s), danger: true, disabled: busy });
    }
    if (!approves && can("counter.manage") && s.status === "needs_owner" && s.needs_owner_reason === "approval") {
      actions.push({ label: t("Admin.Counter.withdrawSale"), onSelect: () => void act(s.id, `/admin/counter/sales/${s.id}/withdraw`), danger: true, disabled: busy });
    }
    return {
      title: `#${s.sale_number}`,
      href: `/admin/counter/receipt/${s.id}`,
      amount: <Money value={Number(s.total_amount)} />,
      aside: <Badge variant={SALE_TONE[s.status] ?? "neutral"}>{getStatusText(s.status)}</Badge>,
      meta: [formatDateTime(s.posting_date), s.cashier?.full_name, reasons],
      detail: <SaleNotes sale={s} />,
      actionsTitle: `#${s.sale_number}`,
      actions,
      footer: approves && s.status === "needs_owner" ? (
        <button type="button" disabled={busy} onClick={() => void act(s.id, `/admin/counter/sales/${s.id}/post-pending`)} className={dButtonVariants({ variant: "outline" })}>
          {t(s.needs_owner_reason === "approval" ? "Admin.Counter.approveSale" : "Admin.Counter.postPendingStock")}
        </button>
      ) : undefined,
    };
  };

  const visibleRows = tab === "all" ? sales : pending.rows;
  const activeLoading = tab === "all" ? salesLoading : pendingLoading;
  const activeError = tab === "all" ? salesError : pendingError;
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
      <AdminPageHeader
        back={{ href: "/admin/counter", label: t("Admin.Counter.backToCounter") }}
        title={t("Admin.Counter.salesTitle")}
        subtitle={t("Admin.SellUi.salesSubtitle")}
      />
      {showTabs && (
        <UnderlineTabs
          asTabs
          ariaLabel={t("Admin.Counter.salesTitle")}
          active={tab}
          items={(["all", "pending"] as const).map((tTab) => ({
            key: tTab,
            label: tTab === "all" ? t("Admin.Counter.tabAll") : t("Admin.Counter.tabPending").replace("{count}", String(pending.total)),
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
        mobileRow={saleMobileRow}
        empty={<TableEmptyState colSpan={colSpan} message={t("Admin.Common.noResults")} />}
      />
      {tab === "all" && (
        <Pagination
          page={page}
          totalPages={totalPages}
          buildHref={(p) => buildAdminListHref("/admin/counter/sales", rawSearch, { page: p })}
        />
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
