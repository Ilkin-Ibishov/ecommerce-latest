import { useCallback, useEffect, useMemo, useState } from "react";
import { ORDER_STATUS_KEYS } from "@/lib/order-status-keys";
import { Link, useLocation, useSearch } from "wouter";
import { createClient } from "@/lib/supabase/client";
import { useAdminList } from "@/lib/hooks/useAdminList";
import { useI18n } from "@/lib/i18n/context";
import { getOrders, type OrderRow } from "@/lib/queries/orders";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { Pagination } from "@/components/admin/Pagination";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { SearchInput } from "@/components/admin/SearchInput";
import { formatDate } from "@/lib/format-date";
import { pendingOrderAgeDays } from "@/lib/pending-order-age";
import { isOrderWindowLate, orderTimeText } from "@/lib/delivery-time";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { Money } from "@/components/ui/money";
import { OrderMarkBadges, useOrderMarks } from "@/components/admin/order-desk/OrderMarkBadges";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { ChipLinks } from "@/components/ui/chip-links";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { orderStatusTone } from "@/lib/design/tones";
import { useOrdersExport } from "@/components/admin/sell-ui/useOrdersExport";
import { CourierReassignPanel } from "@/components/admin/delivery/CourierReassignPanel";
import { AgedOrderHoldsView } from "@/components/admin/AgedOrderHoldsView";
import { agedOrderHoldsHref, parseAgedHoldHours } from "@/lib/queries/order-aged-holds";

const STATUSES = ["pending", "phone_verified", "preparing", "ready_for_dispatch", "shipped", "delivery_failed", "delivered", "refused_at_delivery", "cancelled"];

const STATUS_KEYS = ORDER_STATUS_KEYS;

const FINISHED = new Set(["delivered", "refused_at_delivery", "cancelled"]);

const PAGE_SIZE = 30;

const DATE_INPUT =
  "h-11 min-w-0 flex-1 rounded-[10px] border border-input bg-background px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring sm:flex-none md:h-10";

/**
 * Orders list view. Keyed by the active status tab so a status change remounts
 * and refetches (the bound `status` filter is not a `useAdminList` input). The
 * hook owns URL-driven pagination + the 350 ms debounced search; the status-tab
 * filters, CSV export, columns, and URL query params (page/q/status) are
 * preserved exactly. The header and the status tabs live in the page around it,
 * so the tab line can slide from one status to the next.
 */
function toStartOfDayIso(dateStr: string): string | undefined {
  if (!dateStr) return undefined;
  return new Date(`${dateStr}T00:00:00.000+04:00`).toISOString();
}

function toEndOfDayIso(dateStr: string): string | undefined {
  if (!dateStr) return undefined;
  return new Date(`${dateStr}T23:59:59.999+04:00`).toISOString();
}

// Preserves the prior URL-state behavior, including `status`, `from`, `to` params:
// page omitted when 1, status/q/from/to omitted when empty.
function ordersHref(p: number, s: string | undefined, q: string | undefined, f: string, td: string) {
  const ps = new URLSearchParams();
  if (p > 1) ps.set("page", String(p));
  if (s) ps.set("status", s);
  if (q) ps.set("q", q);
  if (f) ps.set("from", f);
  if (td) ps.set("to", td);
  const qs = ps.toString();
  return `/admin/orders${qs ? `?${qs}` : ""}`;
}

function OrdersListView({ status, fromDate, toDate }: { status: string; fromDate: string; toDate: string }) {
  const { t, locale } = useI18n();
  const [, navigate] = useLocation();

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
  const loadedAt = useMemo(() => new Date(), [rows]);
  // #614: refresh late badges once a minute while the list stays open.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const buildHref = (p: number, s?: string, q?: string, f = fromDate, td = toDate) => ordersHref(p, s, q, f, td);

  // Column set / labels preserved from the prior hand-rolled table (R6.3, R6.5, R6.6); the cells wear design D.
  const columns: Column<OrderRow>[] = [
    {
      key: "order",
      header: t("Admin.Orders.columnOrder"),
      align: "left",
      cell: (o) => (
        <Link href={`/admin/orders/${o.id}`} className="d-link tabular font-mono text-xs font-semibold text-ink">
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
          <div className="font-medium text-ink">{o.customer_name}</div>
          <div className="tabular text-xs text-muted-foreground">{o.customer_phone}</div>
        </>
      ),
    },
    {
      key: "address",
      header: t("Admin.Orders.columnAddress"),
      align: "left",
      className: "admin-col-secondary text-muted-foreground text-xs max-w-[180px] truncate",
      // S10: city and delivery method under the address.
      cell: (o) => (o.city || o.delivery_method_name ? `${o.delivery_address} · ${[o.city, o.delivery_method_name].filter(Boolean).join(", ")}` : o.delivery_address),
    },
    {
      key: "status",
      header: t("Admin.Orders.columnStatus"),
      align: "left",
      cell: (o) => (
        <div className="flex items-center gap-1.5 flex-wrap">
          <Badge variant={orderStatusTone(o.status)}>
            {STATUS_KEYS[o.status] ? t(STATUS_KEYS[o.status]) : String(o.status).replace(/_/g, " ")}
          </Badge>
          {o.status === "pending" && (() => {
            const ageDays = pendingOrderAgeDays(o.created_at, loadedAt);
            if (ageDays === null) return null;
            if (ageDays === 0) return <Badge variant="info">{t("Admin.Orders.pendingNew")}</Badge>;
            const label = ageDays === 1
              ? t("Admin.Orders.pendingWaitingOne")
              : t("Admin.Orders.pendingWaitingDays").replace("{count}", String(ageDays));
            return <Badge variant="danger">{label}</Badge>;
          })()}
          {o.delivery_fee_azn === null && o.status !== "pending" && (
            <Badge variant="warning">{t("Admin.Orders.feeNotSet")}</Badge>
          )}
          {/* #508, #614: the agreed/chosen day and hours, plus late warning if started and not yet left. */}
          {!FINISHED.has(o.status) && (() => {
            const when = orderTimeText(o, locale, t);
            return (
              <>
                {when && o.delivery_time_choice === "date" && (
                  <Badge variant="neutral">{t("DeliveryTime.scheduledFor").replace("{day}", when)}</Badge>
                )}
                {isOrderWindowLate(o, now) && (
                  <Badge variant="danger">{t("DeliveryTime.late")}</Badge>
                )}
              </>
            );
          })()}
          <OrderMarkBadges mark={marks.get(String(o.id))} />
        </div>
      ),
    },
    {
      key: "total",
      header: t("Admin.Orders.columnTotal"),
      align: "right",
      className: "font-semibold text-ink",
      cell: (o) => <Money value={o.total_azn} />,
    },
    {
      key: "date",
      header: t("Admin.Orders.columnDate"),
      align: "right",
      className: "text-muted-foreground text-xs whitespace-nowrap",
      cell: (o) => formatDate(o.created_at),
    },
  ];

  return (
    <div className="space-y-4">
      {/* Search + date range. Search debounce is owned by useAdminList (350 ms); SearchInput
          forwards keystrokes immediately so the committed-search timing is preserved (R6.4). */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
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
            className={DATE_INPUT}
          />
          <span aria-hidden="true" className="text-subtle">–</span>
          <input
            type="date"
            aria-label={t("Admin.Orders.toDate")}
            value={toDate}
            onChange={(e) => navigate(buildHref(1, status, search, fromDate, e.target.value), { replace: true })}
            className={DATE_INPUT}
          />
        </div>
        <span className="tabular text-sm text-muted-foreground sm:ml-auto" aria-live="polite">
          {search
            ? t("Admin.Orders.resultCount").replace("{count}", String(count)).replace("{query}", search)
            : t("Admin.Orders.totalCount").replace("{count}", String(count))}
        </span>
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
  const { t } = useI18n();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const status = params.get("status") ?? "";
  const view = params.get("view") ?? "";
  const isAgedHolds = view === "aged_holds";
  const agedHours = parseAgedHoldHours(params.get("hours"));
  const fromDate = params.get("from") ?? "";
  const toDate = params.get("to") ?? "";
  const q = params.get("q") ?? "";
  // S9: sellers see the list and take orders; export stays the owner's (GET /admin/orders/export: OWNER, §4.4).
  // #541: moving a courier's orders needs orders.manage (POST /admin/couriers/:id/reassign).
  const { isOwner, can } = useAdminRole();
  const exporter = useOrdersExport({ status, q, fromIso: toStartOfDayIso(fromDate), toIso: toEndOfDayIso(toDate) });
  // #498: move a courier's orders to someone else in one step.
  const [reassignOpen, setReassignOpen] = useState(false);

  const tabs = [
    { key: "", label: t("Admin.Orders.statusAll"), href: ordersHref(1, "", q, fromDate, toDate) },
    ...STATUSES.map((s) => ({
      key: s,
      label: STATUS_KEYS[s] ? t(STATUS_KEYS[s]) : s.replace(/_/g, " "),
      href: ordersHref(1, s, q, fromDate, toDate),
    })),
    {
      key: "aged_holds",
      label: t("Admin.Orders.agedHoldsTab"),
      href: agedOrderHoldsHref(),
    },
  ];
  const activeTab = isAgedHolds ? "aged_holds" : status;

  return (
    <div className="space-y-5 md:space-y-6">
      <AdminPageHeader
        title={t("Admin.Orders.title")}
        subtitle={t("Admin.SellUi.ordersSubtitle")}
        actions={
          <div className="flex flex-wrap gap-2">
            {can("orders.manage") && (
              <Button type="button" variant="outline" aria-expanded={reassignOpen} onClick={() => setReassignOpen((v) => !v)}>
                {t("Admin.Delivery.reassignOpen")}
              </Button>
            )}
            {isOwner && !isAgedHolds && exporter.button}
          </div>
        }
      />
      {reassignOpen && can("orders.manage") && <CourierReassignPanel />}
      {exporter.error}
      <ChipLinks items={tabs} active={activeTab} ariaLabel={t("Admin.Orders.columnStatus")} />
      {/* Remount on status/view change so the bound fetcher refetches. */}
      {isAgedHolds ? (
        <AgedOrderHoldsView key={`aged-${agedHours}`} hours={agedHours} />
      ) : (
        <OrdersListView key={status} status={status} fromDate={fromDate} toDate={toDate} />
      )}
    </div>
  );
}
