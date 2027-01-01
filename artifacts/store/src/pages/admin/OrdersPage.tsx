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
import { orderTimeText } from "@/lib/delivery-time";
import { isOrderLate, ORDER_DUE_FILTERS, parseOrderDueFilter, type OrderDueFilter } from "@/lib/order-due";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { Money } from "@/components/ui/money";
import { OrderMarkBadges, useOrderGiftFlags, useOrderMarks } from "@/components/admin/order-desk/OrderMarkBadges";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { ChipLinks } from "@/components/ui/chip-links";
import { FilterBar, type ActiveFilter } from "@/components/admin/FilterBar";
import { LazyRowActions } from "@/components/admin/LazyRowActions";
import type { RowAction } from "@/components/admin/RowActionsSheet";
import { usePhoneLayout } from "@/lib/hooks/usePhoneLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { orderStatusTone } from "@/lib/design/tones";
import { useOrdersExport } from "@/components/admin/sell-ui/useOrdersExport";
import { CourierReassignPanel } from "@/components/admin/delivery/CourierReassignPanel";
import { AgedOrderHoldsView } from "@/components/admin/AgedOrderHoldsView";
import { agedOrderHoldsHref, parseAgedHoldHours } from "@/lib/queries/order-aged-holds";
import { orderLabel } from "@workspace/common";
import { resultCountText } from "@/lib/i18n/plural";

const STATUSES = ["pending", "phone_verified", "preparing", "ready_for_dispatch", "shipped", "delivery_failed", "delivered", "refused_at_delivery", "cancelled"];

const STATUS_KEYS = ORDER_STATUS_KEYS;

const FINISHED = new Set(["delivered", "refused_at_delivery", "cancelled"]);

// #909: the search line in the locale's plural form ("1 result", "3 результата").
const ORDERS_RESULT_KEYS = {
  one: "Admin.Orders.resultCountOne",
  few: "Admin.Orders.resultCountFew",
  many: "Admin.Orders.resultCount",
};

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

interface OrdersQuery {
  page?: number;
  status?: string;
  q?: string;
  from?: string;
  to?: string;
  due?: OrderDueFilter | "";
}

// URL state: page omitted when 1, status/q/from/to/due omitted when empty.
function ordersHref({ page = 1, status, q, from, to, due }: OrdersQuery) {
  const ps = new URLSearchParams();
  if (page > 1) ps.set("page", String(page));
  if (status) ps.set("status", status);
  if (q) ps.set("q", q);
  if (from) ps.set("from", from);
  if (to) ps.set("to", to);
  if (due) ps.set("due", due);
  const qs = ps.toString();
  return `/admin/orders${qs ? `?${qs}` : ""}`;
}

const DUE_KEYS = {
  today: "Admin.Orders.dueToday",
  tomorrow: "Admin.Orders.dueTomorrow",
  late: "Admin.Orders.dueLate",
} as const;

function OrdersListView({ status, fromDate, toDate, due }: { status: string; fromDate: string; toDate: string; due: OrderDueFilter | "" }) {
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
        due,
      }),
    [status, fromIso, toIso, due],
  );

  const { rows, count, loading, error, refetch, page, totalPages, search, searchInput, setSearchInput } = useAdminList<OrderRow>({
    fetcher,
    basePath: "/admin/orders",
    pageSize: PAGE_SIZE,
    deps: [status, fromDate, toDate, due],
  });
  const marks = useOrderMarks(rows.map((o) => String(o.id)));
  const giftFlags = useOrderGiftFlags(rows.map((o) => String(o.id)));
  const loadedAt = useMemo(() => new Date(), [rows]);
  // #614: refresh late badges once a minute while the list stays open.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const buildHref = (page: number, q: string | undefined, from = fromDate, to = toDate) =>
    ordersHref({ page, status, q, from, to, due });

  // Column set / labels preserved from the prior hand-rolled table (R6.3, R6.5, R6.6); the cells wear design D.
  const columns: Column<OrderRow>[] = [
    {
      key: "order",
      header: t("Admin.Orders.columnOrder"),
      align: "left",
      cell: (o) => (
        <Link href={`/admin/orders/${o.id}`} className="d-link tabular font-mono text-xs font-semibold text-ink">
          {orderLabel(o)}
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
          {/* #508, #614, #507, #710: the agreed/chosen day and hours (or ASAP day estimate), plus the late warning. */}
          {!FINISHED.has(o.status) && (() => {
            const when = orderTimeText(o, locale, t);
            return (
              <>
                {when && o.delivery_time_choice === "date" && (
                  <Badge variant="neutral">{t("DeliveryTime.scheduledFor").replace("{day}", when)}</Badge>
                )}
                {when && o.delivery_time_choice === "asap" && (o.promised_from || o.promised_to) && (
                  <Badge variant="neutral">{when}</Badge>
                )}
                {isOrderLate(o, now) && (
                  <Badge variant="danger">{t("DeliveryTime.late")}</Badge>
                )}
              </>
            );
          })()}
          <OrderMarkBadges mark={marks.get(String(o.id))} gift={giftFlags.get(String(o.id))} />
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
        {/* #943 A2: on a phone the dates live in the Filtr sheet. */}
        <div className="flex items-center gap-2 max-md:hidden">
          <input
            type="date"
            aria-label={t("Admin.Orders.fromDate")}
            value={fromDate}
            onChange={(e) => navigate(buildHref(1, search, e.target.value, toDate), { replace: true })}
            className={DATE_INPUT}
          />
          <span aria-hidden="true" className="text-subtle">–</span>
          <input
            type="date"
            aria-label={t("Admin.Orders.toDate")}
            value={toDate}
            onChange={(e) => navigate(buildHref(1, search, fromDate, e.target.value), { replace: true })}
            className={DATE_INPUT}
          />
        </div>
        <span className="tabular text-sm text-muted-foreground sm:ml-auto" aria-live="polite">
          {search
            ? resultCountText(t, locale, ORDERS_RESULT_KEYS, count, search)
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
        mobileRow={(o) => {
          const statusLabel = STATUS_KEYS[o.status] ? t(STATUS_KEYS[o.status]) : String(o.status).replace(/_/g, " ");
          const ageDays = o.status === "pending" ? pendingOrderAgeDays(o.created_at, loadedAt) : null;
          const late = !FINISHED.has(o.status) && isOrderLate(o, now);
          const when = !FINISHED.has(o.status) ? orderTimeText(o, locale, t) : null;
          const whenMeta = when && o.delivery_time_choice === "date"
            ? t("DeliveryTime.scheduledFor").replace("{day}", when)
            : when && o.delivery_time_choice === "asap" && (o.promised_from || o.promised_to)
              ? when
              : null;
          return {
            href: `/admin/orders/${o.id}`,
            title: (
              <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
                <span className="tabular text-xs font-semibold">{orderLabel(o)}</span>
                <span className="font-medium">{o.customer_name}</span>
              </span>
            ),
            amount: <Money value={o.total_azn} />,
            aside: <Badge variant={orderStatusTone(o.status)}>{statusLabel}</Badge>,
            meta: [
              formatDate(o.created_at),
              whenMeta,
              ageDays === 0 ? t("Admin.Orders.pendingNew")
                : ageDays !== null && ageDays > 0
                  ? (ageDays === 1 ? t("Admin.Orders.pendingWaitingOne") : t("Admin.Orders.pendingWaitingDays").replace("{count}", String(ageDays)))
                  : null,
              o.delivery_fee_azn === null && o.status !== "pending" ? t("Admin.Orders.feeNotSet") : null,
              late ? t("DeliveryTime.late") : null,
            ],
          };
        }}
        empty={
          <TableEmptyState
            colSpan={6}
            message={search
              ? t("Admin.Orders.emptySearchState").replace("{query}", search)
              : t("Admin.Orders.emptyState")}
          />
        }
      />

      <Pagination page={page} totalPages={totalPages} buildHref={(p) => buildHref(p, search)} />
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
  const due = parseOrderDueFilter(params.get("due"));
  // S9: sellers see the list and take orders; export stays the owner's (GET /admin/orders/export: OWNER, §4.4).
  // #541: moving a courier's orders needs orders.manage (POST /admin/couriers/:id/reassign).
  const { isOwner, can } = useAdminRole();
  const exporter = useOrdersExport({ status, q, fromIso: toStartOfDayIso(fromDate), toIso: toEndOfDayIso(toDate) });
  // #498: move a courier's orders to someone else in one step.
  const [reassignOpen, setReassignOpen] = useState(false);

  const tabs = [
    { key: "", label: t("Admin.Orders.statusAll"), href: ordersHref({ q, from: fromDate, to: toDate, due }) },
    ...STATUSES.map((s) => ({
      key: s,
      label: STATUS_KEYS[s] ? t(STATUS_KEYS[s]) : s.replace(/_/g, " "),
      href: ordersHref({ status: s, q, from: fromDate, to: toDate, due }),
    })),
    {
      key: "aged_holds",
      label: t("Admin.Orders.agedHoldsTab"),
      href: agedOrderHoldsHref(),
    },
  ];
  const activeTab = isAgedHolds ? "aged_holds" : status;
  // #507: open orders by the day they are due; kept with the status tab, search and dates.
  const dueTabs = [
    { key: "", label: t("Admin.Orders.dueAny"), href: ordersHref({ status, q, from: fromDate, to: toDate }) },
    ...ORDER_DUE_FILTERS.map((d) => ({
      key: d,
      label: t(DUE_KEYS[d]),
      href: ordersHref({ status, q, from: fromDate, to: toDate, due: d }),
      testId: `orders-due-${d}`,
    })),
  ];

  // #943 A2: on a phone the header keeps no buttons; moving a courier's orders and the CSV sit behind "⋯".
  const phone = usePhoneLayout();
  const [, navigate] = useLocation();
  const headerSteps: RowAction[] = [
    ...(can("orders.manage") ? [{ label: t("Admin.Delivery.reassignOpen"), onSelect: () => setReassignOpen((v) => !v) }] : []),
    ...(isOwner && !isAgedHolds ? [{ label: t("Admin.Orders.exportCsv"), onSelect: () => void exporter.run(), disabled: exporter.exporting }] : []),
  ];
  const statusTab = tabs.find((x) => x.key === activeTab && x.key !== "");
  const dueTab = dueTabs.find((x) => x.key === due && x.key !== "");
  const chosen: ActiveFilter[] = [
    ...(statusTab ? [{ key: "status", label: String(statusTab.label), href: ordersHref({ q, from: fromDate, to: toDate, due }) }] : []),
    ...(dueTab ? [{ key: "due", label: String(dueTab.label), href: ordersHref({ status, q, from: fromDate, to: toDate }) }] : []),
    ...(fromDate || toDate ? [{ key: "dates", label: `${fromDate || "…"} – ${toDate || "…"}`, href: ordersHref({ status, q, due }) }] : []),
  ];

  return (
    <div className="space-y-5 md:space-y-6">
      <AdminPageHeader
        title={t("Admin.Orders.title")}
        subtitle={t("Admin.SellUi.ordersSubtitle")}
        actions={phone ? (
          headerSteps.length > 0 && <LazyRowActions title={t("Admin.Orders.title")} actions={headerSteps} />
        ) : (
          <div className="flex flex-wrap gap-2">
            {can("orders.manage") && (
              <Button type="button" variant="outline" aria-expanded={reassignOpen} onClick={() => setReassignOpen((v) => !v)}>
                {t("Admin.Delivery.reassignOpen")}
              </Button>
            )}
            {isOwner && !isAgedHolds && exporter.button}
          </div>
        )}
      />
      {reassignOpen && can("orders.manage") && <CourierReassignPanel />}
      {exporter.error}
      {phone ? (
        <FilterBar
          groups={[
            { label: t("Admin.Orders.columnStatus"), items: tabs, active: activeTab },
            ...(isAgedHolds ? [] : [{ label: t("Admin.Orders.dueAria"), items: dueTabs, active: due }]),
          ]}
          active={chosen}
          clearHref={ordersHref({ q })}
          extra={isAgedHolds ? undefined : (
            <section aria-label={t("Admin.Common.filterDates")}>
              <h3 className="mb-2 text-[13px] font-medium text-muted-foreground">{t("Admin.Common.filterDates")}</h3>
              <div className="flex items-center gap-2">
                <input type="date" aria-label={t("Admin.Orders.fromDate")} value={fromDate} className={DATE_INPUT}
                  onChange={(e) => navigate(ordersHref({ status, q, from: e.target.value, to: toDate, due }), { replace: true })} />
                <span aria-hidden="true" className="text-subtle">–</span>
                <input type="date" aria-label={t("Admin.Orders.toDate")} value={toDate} className={DATE_INPUT}
                  onChange={(e) => navigate(ordersHref({ status, q, from: fromDate, to: e.target.value, due }), { replace: true })} />
              </div>
            </section>
          )}
        />
      ) : (
        <>
          <ChipLinks items={tabs} active={activeTab} ariaLabel={t("Admin.Orders.columnStatus")} />
          {!isAgedHolds && <ChipLinks items={dueTabs} active={due} ariaLabel={t("Admin.Orders.dueAria")} />}
        </>
      )}
      {/* Remount on status/view change so the bound fetcher refetches. */}
      {isAgedHolds ? (
        <AgedOrderHoldsView key={`aged-${agedHours}`} hours={agedHours} />
      ) : (
        <OrdersListView key={`${status}:${due}`} status={status} fromDate={fromDate} toDate={toDate} due={due} />
      )}
    </div>
  );
}
