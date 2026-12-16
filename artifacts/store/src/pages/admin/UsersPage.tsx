import { useCallback, useEffect, useMemo, useState } from "react";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useAdminList } from "@/lib/hooks/useAdminList";
import { useI18n } from "@/lib/i18n/context";
import { DataTable } from "@/components/admin/DataTable";
import { Pagination } from "@/components/admin/Pagination";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { SearchInput } from "@/components/admin/SearchInput";
import { type AdminUser, createCustomerColumns } from "@/components/admin/UserRoleControl";

export function buildUsersHref(opts: { page?: number; q?: string }): string {
  const ps = new URLSearchParams();
  if (opts.page && opts.page > 1) ps.set("page", String(opts.page));
  if (opts.q) ps.set("q", opts.q);
  const qs = ps.toString();
  return `/admin/users${qs ? `?${qs}` : ""}`;
}

/** Customers list page: shows customer accounts only; staff management lives in Settings (#404). */
export default function AdminUsersPage() {
  const { t } = useI18n();
  const [summary, setSummary] = useState({ count: 0, search: "" });

  const fetcher = useCallback(
    async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
      const p = new URLSearchParams({
        page: String(args.offset / args.limit + 1),
        role: "customer",
      });
      if (args.search) p.set("q", args.search);
      const res = await adminFetch(`${apiUrl("/admin/users")}?${p.toString()}`, { signal: args.signal });
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      const data = await res.json();
      return { rows: (data.users ?? []) as AdminUser[], count: (data.total ?? 0) as number };
    },
    [],
  );

  const { rows: users, count, loading, error, page, totalPages, search, searchInput, setSearchInput, refetch } =
    useAdminList<AdminUser>({ fetcher, basePath: "/admin/users", pageSize: 30 });

  useEffect(() => {
    setSummary({ count, search });
  }, [count, search]);

  const buildHref = (p: number) => buildUsersHref({ page: p, q: search });

  const columns = useMemo(() => createCustomerColumns({ t }), [t]);

  return (
    <div className="space-y-5 md:space-y-6">
      <AdminPageHeader
        title={t("Admin.Users.title")}
        subtitle={
          <span className="tabular">
            {summary.search
              ? t("Admin.Users.resultCount")
                  .replace("{count}", String(summary.count))
                  .replace("{query}", summary.search)
              : t("Admin.Users.registeredCount").replace("{count}", String(summary.count))}
          </span>
        }
      />
      <div className="space-y-6">
        <SearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder={t("Admin.Users.searchPlaceholder")}
          debounceMs={0}
        />
        <DataTable<AdminUser>
          columns={columns}
          rows={users}
          loading={loading}
          error={error}
          onRetry={refetch}
          getRowKey={(u) => u.id}
          empty={
            <TableEmptyState
              colSpan={3}
              message={
                search
                  ? t("Admin.Users.emptySearchState").replace("{query}", search)
                  : t("Admin.Users.emptyState")
              }
            />
          }
        />
        <Pagination page={page} totalPages={totalPages} buildHref={buildHref} />
      </div>
    </div>
  );
}
