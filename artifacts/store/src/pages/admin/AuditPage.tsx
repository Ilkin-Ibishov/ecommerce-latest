import { useCallback, useId } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { createClient } from "@/lib/supabase/client";
import { useAdminList } from "@/lib/hooks/useAdminList";
import { useI18n } from "@/lib/i18n/context";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { Pagination } from "@/components/admin/Pagination";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import {
  ACTION_LABEL_KEYS,
  KNOWN_AUDIT_ACTIONS,
  getAuditEntityHref,
} from "@/components/admin/audit-action-labels";
import { formatDateTime } from "@/lib/format-date";

export { KNOWN_AUDIT_ACTIONS };

const ACTION_COLORS: Record<string, string> = {
  create_product: "text-green-400",
  update_product: "text-blue-400",
  delete_product: "text-red-400",
  update_order_status: "text-yellow-400",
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
      className: "text-muted-foreground text-xs whitespace-nowrap",
      cell: (log) => formatDateTime(log.created_at),
    },
    {
      key: "admin",
      header: t("Admin.Audit.columnAdmin"),
      align: "left",
      className: "text-xs",
      cell: (log) => log.users?.full_name ?? t("Admin.Audit.unknownAdmin"),
    },
    {
      key: "action",
      header: t("Admin.Audit.columnAction"),
      align: "left",
      className: "text-xs",
      cell: (log) => (
        <span className={ACTION_COLORS[log.action] ?? "text-foreground"} title={log.action}>
          {formatActionLabel(log.action)}
        </span>
      ),
    },
    {
      key: "entity",
      header: t("Admin.Audit.columnEntity"),
      align: "left",
      className: "text-xs text-muted-foreground",
      cell: (log) => {
        const href = getAuditEntityHref(log.entity, log.entity_id);
        const content = (
          <>
            {log.entity}
            {log.entity_id && <> · <span className="font-mono">{String(log.entity_id).slice(0, 8)}</span></>}
          </>
        );
        return href ? (
          <Link href={href} className="text-primary hover:underline">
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
        const entries = log.changes && typeof log.changes === "object" ? Object.entries(log.changes) : [];
        if (entries.length === 0) {
          return <span className="text-muted-foreground">—</span>;
        }
        return (
          <details className="text-xs">
            <summary className="cursor-pointer text-primary hover:underline select-none">
              {t("Admin.Audit.viewChanges")}
            </summary>
            <dl className="mt-2 space-y-1 bg-muted/40 rounded p-2 font-mono text-[11px] max-w-sm overflow-x-auto">
              {entries.map(([k, v]) => (
                <div key={k} className="flex gap-2">
                  <dt className="text-muted-foreground shrink-0">{k}:</dt>
                  <dd className="break-all text-foreground">{formatChangeValue(v)}</dd>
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
      let query = supabase.from("audit_log")
        .select("*, users(full_name)", { count: "exact" })
        .order("created_at", { ascending: false });

      if (actionFilter) {
        query = query.eq("action", actionFilter);
      }
      if (dateFrom) {
        const startIso = toLocalStartOfDayIso(dateFrom);
        if (startIso) query = query.gte("created_at", startIso);
      }
      if (dateTo) {
        const endIso = toLocalEndOfDayIso(dateTo);
        if (endIso) query = query.lte("created_at", endIso);
      }

      const { data, count, error } = await query.range(args.offset, args.offset + args.limit - 1);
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
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("Admin.Audit.title")}</h1>
        <span className="text-sm text-muted-foreground">{t("Admin.Audit.entries").replace("{count}", String(count))}</span>
      </div>

      {/* Filter toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <select
          aria-label={t("Admin.Audit.columnAction")}
          value={actionFilter}
          onChange={(e) => updateFilters({ action: e.target.value })}
          className="px-3 py-1.5 rounded-lg border border-border bg-card text-sm"
        >
          <option value="">{t("Admin.Audit.filterAllActions")}</option>
          {KNOWN_AUDIT_ACTIONS.map((action) => (
            <option key={action} value={action}>{formatActionLabel(action)}</option>
          ))}
        </select>

        <div className="flex items-center gap-2">
          <label htmlFor={fromDateId} className="text-xs text-muted-foreground">{t("Admin.Audit.filterFrom")}</label>
          <input
            id={fromDateId}
            aria-label={t("Admin.Audit.filterFrom")}
            type="date"
            value={dateFrom}
            onChange={(e) => updateFilters({ from: e.target.value })}
            className="px-3 py-1.5 rounded-lg border border-border bg-card text-sm"
          />
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor={toDateId} className="text-xs text-muted-foreground">{t("Admin.Audit.filterTo")}</label>
          <input
            id={toDateId}
            aria-label={t("Admin.Audit.filterTo")}
            type="date"
            value={dateTo}
            onChange={(e) => updateFilters({ to: e.target.value })}
            className="px-3 py-1.5 rounded-lg border border-border bg-card text-sm"
          />
        </div>
      </div>

      {error && (
        <div role="alert" className="bg-destructive/10 border border-destructive/20 text-destructive text-sm px-4 py-3 rounded-lg flex items-center justify-between">
          <span>{error.message || t("Admin.Common.error")}</span>
          <button type="button" onClick={refetch} className="text-xs underline ml-2">
            {t("Admin.Common.retry")}
          </button>
        </div>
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
