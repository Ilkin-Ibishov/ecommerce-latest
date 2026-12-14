import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { UserPlus, X } from "lucide-react";
import { SellPageHeader } from "@/components/admin/sell-ui/SellPageHeader";
import { BUTTON_ACCENT } from "@/components/admin/sell-ui/panel-classes";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useAdminList } from "@/lib/hooks/useAdminList";
import { useI18n } from "@/lib/i18n/context";
import { DataTable } from "@/components/admin/DataTable";
import { Pagination } from "@/components/admin/Pagination";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { SearchInput } from "@/components/admin/SearchInput";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { AddStaffModal } from "@/components/admin/AddStaffModal";
import { userErrorKey } from "@/components/admin/user-error-key";
import { type AdminUser, type AssignableRole, type StoreRole, createUsersColumns } from "@/components/admin/UserRoleControl";

const VALID_ROLES = new Set(["admin", "staff", "courier", "customer"]);

export function parseUsersRoleFilter(rawSearch: string): string {
  const raw = new URLSearchParams(rawSearch).get("role") ?? "";
  return VALID_ROLES.has(raw) ? raw : "all";
}

export function buildUsersHref(opts: { page?: number; q?: string; role?: string }): string {
  const ps = new URLSearchParams();
  if (opts.page && opts.page > 1) ps.set("page", String(opts.page));
  if (opts.q) ps.set("q", opts.q);
  if (opts.role && opts.role !== "all" && VALID_ROLES.has(opts.role)) {
    ps.set("role", opts.role);
  }
  const qs = ps.toString();
  return `/admin/users${qs ? `?${qs}` : ""}`;
}

/**
 * Users list view. Keyed by `(roleFilter, refreshKey)` in the outer component
 * so role changes and staff additions remount and trigger a fresh `useAdminList`
 * fetch (matching `OrdersPage` and `AuditPage`, while `SHL-003` owns adding
 * refetch support directly to `useAdminList`). The role `<select>` lives in the
 * outer component so changing roles never drops keyboard focus.
 */
function UsersListView({
  roleFilter,
  callerId,
  onSummaryChange,
}: {
  roleFilter: string;
  callerId: string | null;
  onSummaryChange: (summary: { count: number; search: string }) => void;
}) {
  const { t } = useI18n();
  const [roleOverrides, setRoleOverrides] = useState<Record<string, StoreRole>>({});
  const [roleSaving, setRoleSaving] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const { confirm, dialogProps } = useConfirm();

  const fetcher = useCallback(
    async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
      const p = new URLSearchParams({ page: String(args.offset / args.limit + 1) });
      if (args.search) p.set("q", args.search);
      if (roleFilter !== "all") p.set("role", roleFilter);
      const res = await adminFetch(`${apiUrl("/admin/users")}?${p.toString()}`, { signal: args.signal });
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      const data = await res.json();
      return { rows: (data.users ?? []) as AdminUser[], count: (data.total ?? 0) as number };
    },
    [roleFilter],
  );

  const { rows: users, count, loading, error, page, totalPages, search, searchInput, setSearchInput, refetch } =
    useAdminList<AdminUser>({ fetcher, basePath: "/admin/users", pageSize: 30 });

  useEffect(() => {
    setRoleOverrides({});
  }, [users]);

  useEffect(() => {
    onSummaryChange({ count, search });
  }, [count, search, onSummaryChange]);

  const handleRoleChange = useCallback(
    (u: AdminUser, newRole: AssignableRole) => {
      if (newRole === (roleOverrides[u.id] ?? u.role)) return;
      setActionError(null);
      const roleLabel = t(
        newRole === "staff"
          ? "Admin.Users.roleStaff"
          : newRole === "courier"
            ? "Admin.Users.roleCourier"
            : "Admin.Users.roleCustomer",
      );
      confirm({
        title: t("Admin.Users.changeRoleTitle"),
        message: t("Admin.Users.changeRoleMessage")
          .replace("{name}", u.full_name ?? u.phone)
          .replace("{role}", roleLabel),
        onConfirm: async () => {
          setRoleSaving(u.id);
          const res = await adminFetch(apiUrl(`/admin/users/${u.id}/role`), {
            method: "PATCH",
            body: JSON.stringify({ role: newRole }),
          });
          if (res.ok) setRoleOverrides((prev) => ({ ...prev, [u.id]: newRole }));
          else {
            const data = await res.json().catch(() => ({}));
            setActionError(t(userErrorKey(data.error)));
          }
          setRoleSaving(null);
        },
      });
    },
    [confirm, roleOverrides, t],
  );

  const buildHref = (p: number) => buildUsersHref({ page: p, q: search, role: roleFilter });

  const columns = useMemo(
    () => createUsersColumns({ t, callerId, roleOverrides, roleSaving, onRoleChange: handleRoleChange }),
    [t, callerId, roleOverrides, roleSaving, handleRoleChange],
  );

  return (
    <div className="space-y-6">
      {actionError && (
        <div
          role="alert"
          className="d-fade flex items-center justify-between gap-3 rounded-[10px] bg-destructive/10 py-1 pl-4 pr-1 text-sm text-destructive"
        >
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} aria-label={t("Admin.Common.close")}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-[10px] hover:bg-destructive/10 md:size-9">
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}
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
            colSpan={5}
            message={
              search
                ? t("Admin.Users.emptySearchState").replace("{query}", search)
                : t("Admin.Users.emptyState")
            }
          />
        }
      />
      <Pagination page={page} totalPages={totalPages} buildHref={buildHref} />
      <ConfirmDialog
        {...dialogProps}
        confirmLabel={t("Admin.Common.confirm")}
        cancelLabel={t("Admin.Common.cancel")}
      />
    </div>
  );
}

export default function AdminUsersPage() {
  const { t } = useI18n();
  const rawSearch = useSearch();
  const [, navigate] = useLocation();
  const roleFilter = parseUsersRoleFilter(rawSearch);
  const [addStaffOpen, setAddStaffOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const { userId: callerId } = useAdminRole();
  const [summary, setSummary] = useState({ count: 0, search: "" });

  const handleRoleFilterChange = (nextRole: string) => {
    const currentQ = new URLSearchParams(rawSearch).get("q") ?? "";
    navigate(buildUsersHref({ page: 1, q: currentQ, role: nextRole }));
  };

  return (
    <div className="space-y-5 md:space-y-6">
      <SellPageHeader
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
        actions={
        <>
          <select
            value={roleFilter}
            onChange={(e) => handleRoleFilterChange(e.target.value)}
            aria-label={t("Admin.Users.filterRole")}
            className="h-11 min-w-0 flex-1 rounded-[10px] border border-input bg-background px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring sm:flex-none md:h-10"
          >
            <option value="all">{t("Admin.Users.allRoles")}</option>
            <option value="admin">{t("Admin.Users.roleAdmin")}</option>
            <option value="staff">{t("Admin.Users.roleStaff")}</option>
            <option value="courier">{t("Admin.Users.roleCourier")}</option>
            <option value="customer">{t("Admin.Users.roleCustomer")}</option>
          </select>
          <button
            type="button"
            onClick={() => setAddStaffOpen(true)}
            className={BUTTON_ACCENT}
          >
            <UserPlus className="size-4" aria-hidden="true" />
            {t("Admin.Users.addStaff")}
          </button>
        </>
        }
      />
      <UsersListView
        key={`${roleFilter}|${refreshKey}`}
        roleFilter={roleFilter}
        callerId={callerId}
        onSummaryChange={setSummary}
      />
      <AddStaffModal
        open={addStaffOpen}
        onClose={() => setAddStaffOpen(false)}
        onCreated={() => setRefreshKey((k) => k + 1)}
      />
    </div>
  );
}
