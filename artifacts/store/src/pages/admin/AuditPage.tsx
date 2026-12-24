import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { createClient } from "@/lib/supabase/client";
import { selectAuditLog } from "@/lib/queries/admin-reads";
import { useAdminList } from "@/lib/hooks/useAdminList";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useI18n } from "@/lib/i18n/context";
import { adminFetch } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { DataTable } from "@/components/admin/DataTable";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Pagination } from "@/components/admin/Pagination";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { KNOWN_AUDIT_ACTIONS } from "@/components/admin/audit-action-labels";
import { dButtonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { auditColumns, type AuditLogRow } from "@/pages/admin/audit/audit-columns";
import { AuditFilterBar, type AuditPerson } from "@/pages/admin/audit/AuditFilterBar";
import {
  actionsFilter,
  buildAuditHref,
  parseAuditFilters,
  toLocalEndOfDayIso,
  toLocalStartOfDayIso,
  type AuditFilters,
} from "@/pages/admin/audit/audit-filters";

export { KNOWN_AUDIT_ACTIONS, buildAuditHref, parseAuditFilters, toLocalEndOfDayIso, toLocalStartOfDayIso };

const PAGE_SIZE = 50;

/** The team (owner, sellers, couriers) for the Kim filter; a failed load leaves the filter with only "Hamısı". */
function useAuditPeople(): AuditPerson[] {
  const [people, setPeople] = useState<AuditPerson[]>([]);
  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => adminFetch(`${apiUrl("/admin/users")}?role=team&page=1`))
      .then((res) => (res?.ok ? res.json() : { users: [] }))
      .then((data: { users?: Array<{ id: string; full_name: string | null; phone: string | null }> }) => {
        if (cancelled) return;
        setPeople((data.users ?? []).map((u) => ({ id: u.id, name: u.full_name || u.phone || u.id.slice(0, 8) }))
          .sort((a, b) => a.name.localeCompare(b.name, "az")));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  return people;
}

export default function AdminAuditPage() {
  const { t } = useI18n();
  const rawSearch = useSearch();
  const [, setLocation] = useLocation();
  const { userId } = useAdminRole();
  const filters = useMemo(() => parseAuditFilters(rawSearch), [rawSearch]);
  const { actor, area, action, from, to } = filters;
  const people = useAuditPeople();
  const columns = useMemo(() => auditColumns(t, userId), [t, userId]);

  const fetcher = useCallback(
    async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
      const { data, count, error } = await selectAuditLog(createClient(), {
        actions: actionsFilter({ actor, area, action, from, to }),
        actorId: actor || null,
        fromIso: from ? toLocalStartOfDayIso(from) : null,
        toIso: to ? toLocalEndOfDayIso(to) : null,
        offset: args.offset,
        limit: args.limit,
      });
      if (error) throw new Error(error.message || "Failed to load audit log");
      return { rows: (data ?? []) as unknown as AuditLogRow[], count: count ?? 0 };
    },
    [actor, area, action, from, to],
  );

  const { rows: logs, count, loading, error, page, totalPages, refetch } = useAdminList<AuditLogRow>({
    fetcher,
    basePath: "/admin/audit",
    pageSize: PAGE_SIZE,
    deps: [actor, area, action, from, to],
  });

  const onChange = (next: AuditFilters) => setLocation(buildAuditHref({ ...next, page: 1 }));

  return (
    <div className="space-y-5 md:space-y-6">
      <AdminPageHeader
        title={t("Admin.Audit.title")}
        subtitle={<><span>{t("Admin.SellUi.auditSubtitle")}</span>{" "}<span className="tabular">{t("Admin.Audit.entries").replace("{count}", String(count))}</span></>}
      />

      <AuditFilterBar filters={filters} people={people} onChange={onChange} />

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

      <Pagination page={page} totalPages={totalPages} buildHref={(p) => buildAuditHref({ ...filters, page: p })} />
    </div>
  );
}
