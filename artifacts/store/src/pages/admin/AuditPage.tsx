import { useCallback, useId } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { createClient } from "@/lib/supabase/client";
import { selectAuditLog } from "@/lib/queries/admin-reads";
import { useAdminList } from "@/lib/hooks/useAdminList";
import { useI18n } from "@/lib/i18n/context";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Badge } from "@/components/ui/badge";
import type { Tone } from "@/lib/design/tones";
import { Pagination } from "@/components/admin/Pagination";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import {
  ACTION_LABEL_KEYS,
  ENTITY_LABEL_KEYS,
  KNOWN_AUDIT_ACTIONS,
  getAuditEntityHref,
} from "@/components/admin/audit-action-labels";
import { fallbackAuditLabel, isAuditDeleteAction, readAuditDetails } from "@/components/admin/audit-details";
import { formatDateTime } from "@/lib/format-date";
import { dButtonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";

export { KNOWN_AUDIT_ACTIONS };

const ACTION_TONE: Record<string, Tone> = {
  create_product: "success",
  update_product: "neutral",
  delete_product: "danger",
  update_order_status: "warning",
};

function formatChangeValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/** Convert a YYYY-MM-DD date input to the local start-of-day (00:00:00.000) ISO timestamp. */
export function toLocalStartOfDayIso(dateStr: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0).toISOString();
}

/** Convert a YYYY-MM-DD date input to the local end-of-day (23:59:59.999) ISO timestamp. */
export function toLocalEndOfDayIso(dateStr: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999).toISOString();
}

export function parseAuditFilters(rawSearch: string): {
  action: string;
  from: string;
  to: string;
} {
  const params = new URLSearchParams(rawSearch);
  return {
    action: params.get("action") ?? "",
    from: params.get("from") ?? "",
    to: params.get("to") ?? "",
  };
}

export function buildAuditHref(opts: {
  page?: number;
  action?: string;
  from?: string;
  to?: string;
}): string {
  const params = new URLSearchParams();
  if (opts.page && opts.page > 1) params.set("page", String(opts.page));
  if (opts.action) params.set("action", opts.action);
  if (opts.from) params.set("from", opts.from);
  if (opts.to) params.set("to", opts.to);
  const qs = params.toString();
  return `/admin/audit${qs ? `?${qs}` : ""}`;
}

const PAGE_SIZE = 50;

interface AuditLogRow {
  id: string;
  created_at: string;
  action: string;
  entity: string | null;
  entity_id: string | null;
  changes?: Record<string, unknown> | null;
  users: { full_name: string | null } | null;
}

export default function AdminAuditPage() {
  const { t } = useI18n();
  const rawSearch = useSearch();
  const [, setLocation] = useLocation();
  const { action: actionFilter, from: dateFrom, to: dateTo } = parseAuditFilters(rawSearch);
  const fromDateId = useId();
  const toDateId = useId();

  const formatActionLabel = (action: string) => {
    const key = ACTION_LABEL_KEYS[action];
    return key ? t(key) : action;
  };

  const columns: Column<AuditLogRow>[] = [
    {
      key: "time",
      header: t("Admin.Audit.columnTime"),
      align: "left",
      className: "tabular text-muted-foreground text-xs whitespace-nowrap",
      cell: (log) => formatDateTime(log.created_at),
    },
    {
      key: "admin",
      header: t("Admin.Audit.columnAdmin"),
      align: "left",
      className: "text-sm font-medium text-ink",
      cell: (log) => log.users?.full_name ?? t("Admin.Audit.unknownAdmin"),
    },
    {
      key: "action",
      header: t("Admin.Audit.columnAction"),
      align: "left",
      className: "text-xs",
      cell: (log) => (
        <Badge variant={ACTION_TONE[log.action] ?? "neutral"} title={log.action}>
          {formatActionLabel(log.action)}
        </Badge>
      ),
    },
    {
      key: "entity",
      header: t("Admin.Audit.columnEntity"),
      align: "left",
      className: "text-xs text-muted-foreground",
      cell: (log) => {
        const deleted = isAuditDeleteAction(log.action);
        const href = deleted ? null : getAuditEntityHref(log.entity, log.entity_id);
        const labelKey = log.entity ? ENTITY_LABEL_KEYS[log.entity] : undefined;
        const typeLabel = labelKey ? t(labelKey) : log.entity;
        // #652: the name saved with the line, so a renamed or deleted target is still recognisable.
        const name = readAuditDetails(log.changes).label ?? fallbackAuditLabel(log.entity, log.entity_id);
        const content = (
          <span className="inline-flex flex-wrap items-baseline gap-x-1">
            <span>{typeLabel}</span>
            {name && <span className="font-medium text-ink break-words">· {name}</span>}
            {deleted && <span className="text-muted-foreground">({t("Admin.Audit.deletedTag")})</span>}
          </span>
        );
        return href ? (
          <Link href={href} className="d-link text-ink">
            {content}
          </Link>
        ) : content;
      },
    },
    {
      key: "changes",
      header: t("Admin.Audit.columnDetails"),
      align: "left",
      className: "text-xs",
      cell: (log) => {
        const { rows: entries } = readAuditDetails(log.changes);
        if (entries.length === 0) {
          return <span className="text-muted-foreground">—</span>;
        }
        return (
          <details className="text-xs">
            <summary className="inline-flex min-h-9 cursor-pointer select-none items-center font-medium text-ink underline-offset-2 hover:underline">
              {t("Admin.Audit.viewChanges")}
            </summary>
            <dl className="d-fade mt-2 max-w-sm space-y-1 overflow-x-auto rounded-[10px] bg-muted p-3 font-mono text-[11px]">
              {entries.map((row) => (
                <div key={row.key} className="flex gap-2">
                  <dt className="text-muted-foreground shrink-0">{row.key}:</dt>
                  <dd className="break-all text-ink">
                    {row.isChange
                      ? `${formatChangeValue(row.before)} → ${formatChangeValue(row.after)}`
                      : formatChangeValue(row.value)}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        );
      },
    },
  ];

  const fetcher = useCallback(
    async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
      const supabase = createClient();
      const { data, count, error } = await selectAuditLog(supabase, {
        action: actionFilter,
        fromIso: dateFrom ? toLocalStartOfDayIso(dateFrom) : null,
        toIso: dateTo ? toLocalEndOfDayIso(dateTo) : null,
        offset: args.offset,
        limit: args.limit,
      });
      if (error) {
        throw new Error(error.message || "Failed to load audit log");
      }
      return { rows: (data ?? []) as unknown as AuditLogRow[], count: count ?? 0 };
    },
    [actionFilter, dateFrom, dateTo],
  );

  const { rows: logs, count, loading, error, page, totalPages, refetch } = useAdminList<AuditLogRow>({
    fetcher,
    basePath: "/admin/audit",
    pageSize: PAGE_SIZE,
    deps: [actionFilter, dateFrom, dateTo],
  });

  const updateFilters = (next: { action?: string; from?: string; to?: string }) => {
    setLocation(
      buildAuditHref({
        page: 1,
        action: next.action ?? actionFilter,
        from: next.from ?? dateFrom,
        to: next.to ?? dateTo,
      }),
    );
  };

  return (
    <div className="space-y-5 md:space-y-6">
      <AdminPageHeader
        title={t("Admin.Audit.title")}
        subtitle={<><span>{t("Admin.SellUi.auditSubtitle")}</span>{" "}<span className="tabular">{t("Admin.Audit.entries").replace("{count}", String(count))}</span></>}
      />

      {/* Filter toolbar */}
      <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-center">
        <select
          aria-label={t("Admin.Audit.columnAction")}
          value={actionFilter}
          onChange={(e) => updateFilters({ action: e.target.value })}
          className="col-span-2 h-11 rounded-[10px] border border-input bg-background px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring md:h-10 sm:col-span-1"
        >
          <option value="">{t("Admin.Audit.filterAllActions")}</option>
          {KNOWN_AUDIT_ACTIONS.map((action) => (
            <option key={action} value={action}>{formatActionLabel(action)}</option>
          ))}
        </select>

        <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
          <label htmlFor={fromDateId} className="text-xs text-muted-foreground">{t("Admin.Audit.filterFrom")}</label>
          <input
            id={fromDateId}
            aria-label={t("Admin.Audit.filterFrom")}
            type="date"
            value={dateFrom}
            onChange={(e) => updateFilters({ from: e.target.value })}
            className="min-w-0 h-11 rounded-[10px] border border-input bg-background px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring md:h-10"
          />
        </div>

        <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
          <label htmlFor={toDateId} className="text-xs text-muted-foreground">{t("Admin.Audit.filterTo")}</label>
          <input
            id={toDateId}
            aria-label={t("Admin.Audit.filterTo")}
            type="date"
            value={dateTo}
            onChange={(e) => updateFilters({ to: e.target.value })}
            className="min-w-0 h-11 rounded-[10px] border border-input bg-background px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring md:h-10"
          />
        </div>
      </div>

      {error && (
        <Notice
          tone="danger"
          action={<button type="button" onClick={refetch} className={dButtonVariants({ variant: "outline" })}>{t("Admin.Common.retry")}</button>}
        >
          {error.message || t("Admin.Common.error")}
        </Notice>
      )}

      <DataTable<AuditLogRow>
        columns={columns}
        rows={logs}
        loading={loading}
        getRowKey={(log) => String(log.id)}
        empty={
          <TableEmptyState
            colSpan={5}
            message={error ? (error.message || t("Admin.Common.error")) : t("Admin.Audit.emptyState")}
          />
        }
      />

      <Pagination
        page={page}
        totalPages={totalPages}
        buildHref={(p) => buildAuditHref({ page: p, action: actionFilter, from: dateFrom, to: dateTo })}
      />
    </div>
  );
}
