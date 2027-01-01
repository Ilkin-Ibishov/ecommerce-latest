import { useCallback } from "react";
import { Link, useLocation } from "wouter";
import {
  AGED_HOLD_HOUR_OPTIONS,
  agedOrderHoldsHref,
  fetchAgedOrderHolds,
  type AgedOrderHoldRow,
} from "@/lib/queries/order-aged-holds";
import { useAdminList } from "@/lib/hooks/useAdminList";
import { useI18n } from "@/lib/i18n/context";
import { pluralKey } from "@/lib/i18n/plural";
import { ORDER_STATUS_KEYS } from "@/lib/order-status-keys";
import { orderStatusTone } from "@/lib/design/tones";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { Pagination } from "@/components/admin/Pagination";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/ui/money";
import { NativeSelect } from "@/components/ui/input";
import { orderLabel } from "@workspace/common";

const PAGE_SIZE = 25;

export type { AgedOrderHoldRow };

function formatAge(t: (key: string) => string, ageHours: number): string {
  if (ageHours >= 48) {
    const days = Math.floor(ageHours / 24);
    return t("Admin.Orders.ageDays").replace("{count}", String(days));
  }
  return t("Admin.Orders.ageHours").replace("{count}", String(ageHours));
}

export function AgedOrderHoldsView({ hours }: { hours: string }) {
  const { t, locale } = useI18n();
  const [, navigate] = useLocation();

  const fetcher = useCallback(
    (args: { offset: number; limit: number; search: string; signal: AbortSignal }) =>
      fetchAgedOrderHolds({ hours, limit: args.limit, offset: args.offset, signal: args.signal }),
    [hours],
  );

  const { rows, count, loading, error, refetch, page, totalPages } = useAdminList<AgedOrderHoldRow>({
    fetcher,
    basePath: "/admin/orders",
    pageSize: PAGE_SIZE,
    deps: [hours],
  });

  const columns: Column<AgedOrderHoldRow>[] = [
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
        <div>
          <div className="font-medium text-ink">{o.customer_name}</div>
          <a href={`tel:${o.customer_phone}`} className="d-link tabular text-xs text-muted-foreground">
            {o.customer_phone}
          </a>
        </div>
      ),
    },
    {
      key: "status",
      header: t("Admin.Orders.columnStatus"),
      align: "left",
      cell: (o) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={orderStatusTone(o.status)}>
            {ORDER_STATUS_KEYS[o.status] ? t(ORDER_STATUS_KEYS[o.status]) : o.status.replace(/_/g, " ")}
          </Badge>
          {o.no_answer && <Badge variant="warning">{t("Admin.OrderDesk.markNoAnswer")}</Badge>}
        </div>
      ),
    },
    {
      key: "held",
      header: t("Admin.Orders.columnHeldUnits"),
      align: "left",
      className: "tabular text-xs text-muted-foreground whitespace-nowrap",
      cell: (o) =>
        t("Admin.Orders.heldUnitsSummary")
          .replace("{units}", String(o.held_units))
          .replace("{lines}", String(o.held_lines)),
    },
    {
      key: "age",
      header: t("Admin.Orders.columnHoldAge"),
      align: "left",
      cell: (o) => (
        <Badge variant="warning" className="tabular whitespace-nowrap">
          {formatAge(t, o.age_hours)}
        </Badge>
      ),
    },
    {
      key: "total",
      header: t("Admin.Orders.columnTotal"),
      align: "right",
      className: "font-semibold text-ink whitespace-nowrap",
      cell: (o) => <Money value={o.total_azn} />,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <label htmlFor="aged-holds-hours" className="text-sm text-muted-foreground">
            {t("Admin.Orders.agedHoldsThreshold")}
          </label>
          <NativeSelect
            id="aged-holds-hours"
            size="sm"
            aria-label={t("Admin.Orders.agedHoldsThresholdAria")}
            value={hours}
            onChange={(e) => navigate(agedOrderHoldsHref(1, e.target.value), { replace: true })}
            className="w-auto min-w-[120px]"
          >
            {AGED_HOLD_HOUR_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {t(`Admin.Orders.hours${opt}`)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <span className="tabular text-sm text-muted-foreground sm:ml-auto" aria-live="polite">
          {t(pluralKey(locale, count, {
            one: "Admin.Orders.agedHoldsTotalOne",
            few: "Admin.Orders.agedHoldsTotalFew",
            many: "Admin.Orders.agedHoldsTotal",
          })).replace("{count}", String(count))}
        </span>
      </div>

      <DataTable<AgedOrderHoldRow>
        columns={columns}
        rows={rows}
        loading={loading}
        error={error}
        onRetry={refetch}
        getRowKey={(o) => String(o.id)}
        empty={
          <TableEmptyState
            colSpan={6}
            message={t("Admin.Orders.agedHoldsEmpty").replace("{hours}", hours)}
          />
        }
      />

      <Pagination page={page} totalPages={totalPages} buildHref={(p) => agedOrderHoldsHref(p, hours)} />
    </div>
  );
}
