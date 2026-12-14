import { useCallback, useState } from "react";
import { ORDER_STATUS_KEYS } from "@/lib/order-status-keys";
import { Link, useLocation, useSearch } from "wouter";
import { Download } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useAdminList } from "@/lib/hooks/useAdminList";
import { useI18n } from "@/lib/i18n/context";
import { getOrders, type OrderRow } from "@/lib/queries/orders";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { Pagination } from "@/components/admin/Pagination";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { SearchInput } from "@/components/admin/SearchInput";
import { formatDate } from "@/lib/format-date";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { OrderMarkBadges, useOrderMarks } from "@/components/admin/order-desk/OrderMarkBadges";

const STATUS_COLORS: Record<string, string> = {
  pending: "bg-yellow-500/20 text-yellow-400",
  phone_verified: "bg-blue-500/20 text-blue-400",
  courier_assigned: "bg-purple-500/20 text-purple-400",
  shipped: "bg-indigo-500/20 text-indigo-400",
  delivered: "bg-green-500/20 text-green-400",
  refused_at_delivery: "bg-red-500/20 text-red-400",
  cancelled: "bg-gray-500/20 text-gray-400",
};

const STATUSES = ["pending", "phone_verified", "courier_assigned", "shipped", "delivered", "refused_at_delivery", "cancelled"];

const STATUS_KEYS = ORDER_STATUS_KEYS;

const PAGE_SIZE = 30;

/**
 * Orders list view. Keyed by the active status tab so a status change remounts
 * and refetches (the bound `status` filter is not a `useAdminList` input). The
 * hook owns URL-driven pagination + the 350 ms debounced search; the status-tab
 * filters, CSV export, columns, and URL query params (page/q/status) are
 * preserved exactly.
 */
function toStartOfDayIso(dateStr: string): string | undefined {
  if (!dateStr) return undefined;
  return new Date(`${dateStr}T00:00:00.000+04:00`).toISOString();
}

function toEndOfDayIso(dateStr: string): string | undefined {
  if (!dateStr) return undefined;
  return new Date(`${dateStr}T23:59:59.999+04:00`).toISOString();
}

function OrdersListView({ status, fromDate, toDate }: { status: string; fromDate: string; toDate: string }) {
  const { t } = useI18n();
  const [, navigate] = useLocation();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  // S9: sellers see the list and take orders; export stays the owner's.
  const { isAdmin } = useAdminRole();

  const fromIso = toStartOfDayIso(fromDate);
  const toIso = toEndOfDayIso(toDate);

  const fetcher = useCallback(
    (args: { offset: number; limit: number; search: string; signal: AbortSignal }) =>
      getOrders(createClient(), {
        offset: args.offset,
        limit: args.limit,
        search: args.search,
        status,
        from: fromIso,
        to: toIso,
      }),
    [status, fromIso, toIso],
  );

  const { rows, count, loading, error, refetch, page, totalPages, search, searchInput, setSearchInput } = useAdminList<OrderRow>({
    fetcher,
    basePath: "/admin/orders",
    pageSize: PAGE_SIZE,
    deps: [status, fromDate, toDate],
  });
  const marks = useOrderMarks(rows.map((o) => String(o.id)));

  // Preserves the prior URL-state behavior, including `status`, `from`, `to` params:
  // page omitted when 1, status/q/from/to omitted when empty.
  const buildHref = (p: number, s?: string, q?: string, f = fromDate, td = toDate) => {
    const ps = new URLSearchParams();
    if (p > 1) ps.set("page", String(p));
    if (s) ps.set("status", s);
    if (q) ps.set("q", q);
    if (f) ps.set("from", f);
    if (td) ps.set("to", td);
    const qs = ps.toString();
    return `/admin/orders${qs ? `?${qs}` : ""}`;
  };

  // Column set / labels / cell rendering preserved byte-for-byte from the prior
  // hand-rolled table (R6.3, R6.5, R6.6).
  const columns: Column<OrderRow>[] = [
    {
      key: "order",
      header: t("Admin.Orders.columnOrder"),
      align: "left",
      cell: (o) => (
        <Link href={`/admin/orders/${o.id}`} className="font-mono text-xs text-brand hover:underline">
          #{String(o.id).slice(0, 8).toUpperCase()}
        </Link>
      ),
    },
    {
      key: "customer",
      header: t("Admin.Orders.columnCustomer"),
      align: "left",
      cell: (o) => (
        <>
          <div className="font-medium">{o.customer_name}</div>
          <div className="text-xs text-muted-foreground">{o.customer_phone}</div>
        </>
      ),
    },
    {
      key: "address",
      header: t("Admin.Orders.columnAddress"),
      align: "left",
      className: "admin-col-secondary text-muted-foreground text-xs max-w-[160px] truncate",
      // S10: city and delivery method under the address.
      cell: (o) => (o.city || o.delivery_method_name ? `${o.delivery_address} · ${[o.city, o.delivery_method_name].filter(Boolean).join(", ")}` : o.delivery_address),
    },
    {
      key: "status",
      header: t("Admin.Orders.columnStatus"),
      align: "left",
      cell: (o) => (
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[o.status] ?? "bg-muted text-muted-foreground"}`}>
            {STATUS_KEYS[o.status] ? t(STATUS_KEYS[o.status]) : String(o.status).replace(/_/g, " ")}
          </span>
          {o.delivery_fee_azn === null && o.status !== "pending" && (
            <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-amber-500/20 text-amber-600 dark:text-amber-400">
              {t("Admin.Orders.feeNotSet")}
            </span>
          )}
          <OrderMarkBadges mark={marks.get(String(o.id))} />
        </div>
      ),
    },
    {
      key: "total",
      header: t("Admin.Orders.columnTotal"),
      align: "right",
      className: "font-medium",
      cell: (o) => `${Number(o.total_azn).toFixed(2)} AZN`,
    },
    {
      key: "date",
      header: t("Admin.Orders.columnDate"),
      align: "right",
      className: "text-muted-foreground text-xs",
      cell: (o) => formatDate(o.created_at),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">{t("Admin.Orders.title")}</h1>
        <div className="flex items-center gap-3">
          <span className="text-sm text-muted-foreground">
            {search
              ? t("Admin.Orders.resultCount").replace("{count}", String(count)).replace("{query}", search)
              : t("Admin.Orders.totalCount").replace("{count}", String(count))}
          </span>
          <Link
            href="/admin/orders/new"
            className="px-3 py-1.5 rounded-lg bg-foreground text-background text-sm font-medium hover:opacity-90 transition"
          >
            {t("Admin.OrderDesk.newOrder")}
          </Link>
          {isAdmin && (
          <button
            type="button"
            disabled={exporting}
            onClick={async () => {
              if (exporting) return;
              setExporting(true);
              setExportError(null);
              try {
                const ps = new URLSearchParams();
                if (status) ps.set("status", status);
                if (search) ps.set("q", search);
                if (fromIso) ps.set("from", fromIso);
                if (toIso) ps.set("to", toIso);
                const res = await adminFetch(`${apiUrl("/admin/orders/export")}?${ps.toString()}`);
                if (!res.ok) {
                  setExportError(t("Admin.Orders.exportFailed"));
                  return;
                }
                const blob = await res.blob();
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `orders-${new Date().toISOString().slice(0, 10)}.csv`;
                a.click();
                URL.revokeObjectURL(url);
              } catch {
                setExportError(t("Admin.Orders.exportFailed"));
              } finally {
                setExporting(false);
              }
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-sm text-muted-foreground hover:bg-muted transition disabled:opacity-50"
          >
            <Download size={13} /> {t("Admin.Orders.exportCsv")}
          </button>
          )}
        </div>
      </div>

      {exportError && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {exportError}
        </div>
      )}

      {/* Search + date range + status filters */}
      <div className="flex flex-col sm:flex-row gap-3 flex-wrap items-start sm:items-center">
        {/* Search input — debounce owned by useAdminList (350 ms); SearchInput
            forwards keystrokes immediately so the committed-search timing is
            preserved (R6.4). */}
        <SearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder={t("Admin.Orders.searchPlaceholder")}
          debounceMs={0}
        />

        <div className="flex items-center gap-2">
          <input
            type="date"
            aria-label={t("Admin.Orders.fromDate")}
            value={fromDate}
            onChange={(e) => navigate(buildHref(1, status, search, e.target.value, toDate), { replace: true })}
            className="px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs"
          />
          <input
            type="date"
            aria-label={t("Admin.Orders.toDate")}
            value={toDate}
            onChange={(e) => navigate(buildHref(1, status, search, fromDate, e.target.value), { replace: true })}
            className="px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs"
          />
        </div>

        {/* Status tabs */}
        <div className="flex gap-2 flex-wrap">
          <Link
            href={buildHref(1, "", search)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${!status ? "bg-primary text-primary-foreground" : "bg-muted/50 text-muted-foreground hover:bg-muted"}`}
          >
            {t("Admin.Orders.statusAll")}
          </Link>
          {STATUSES.map((s) => (
            <Link
              key={s}
              href={buildHref(1, s, search)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${status === s ? "bg-primary text-primary-foreground" : "bg-muted/50 text-muted-foreground hover:bg-muted"}`}
            >
              {STATUS_KEYS[s] ? t(STATUS_KEYS[s]) : s.replace(/_/g, " ")}
            </Link>
          ))}
        </div>
      </div>

      <DataTable<OrderRow>
        columns={columns}
        rows={rows}
        loading={loading}
        error={error}
        onRetry={refetch}
        getRowKey={(o) => String(o.id)}
        empty={
          <TableEmptyState
            colSpan={6}
            message={search
              ? t("Admin.Orders.emptySearchState").replace("{query}", search)
              : t("Admin.Orders.emptyState")}
          />
        }
      />

      <Pagination page={page} totalPages={totalPages} buildHref={(p) => buildHref(p, status, search)} />
    </div>
  );
}

export default function AdminOrdersPage() {
  const search = useSearch();
  const params = new URLSearchParams(search);
  const status = params.get("status") ?? "";
  const fromDate = params.get("from") ?? "";
  const toDate = params.get("to") ?? "";
  // Remount on status change so the status-bound fetcher refetches.
  return <OrdersListView key={status} status={status} fromDate={fromDate} toDate={toDate} />;
}
