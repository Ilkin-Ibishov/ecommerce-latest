import { useCallback, useEffect, useMemo, useState } from "react";
import { UserPlus } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useAdminList } from "@/lib/hooks/useAdminList";
import { useI18n } from "@/lib/i18n/context";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { DataTable } from "@/components/admin/DataTable";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { SearchInput } from "@/components/admin/SearchInput";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { AddStaffModal } from "@/components/admin/AddStaffModal";
import { userErrorKey } from "@/components/admin/user-error-key";
import {
  type AdminUser,
  type AssignableRole,
  type StoreRole,
  createUsersColumns,
} from "@/components/admin/UserRoleControl";
import { dButtonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";

function StaffListView({
  callerId,
}: {
  callerId: string | null;
}) {
  const { t } = useI18n();
  const [roleOverrides, setRoleOverrides] = useState<Record<string, StoreRole>>({});
  const [roleSaving, setRoleSaving] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [inviteSending, setInviteSending] = useState<string | null>(null);
  const { confirm, dialogProps } = useConfirm();

  const fetcher = useCallback(
    async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
      const p = new URLSearchParams({
        page: String(args.offset / args.limit + 1),
        role: "team",
      });
      if (args.search) p.set("q", args.search);
      const res = await adminFetch(`${apiUrl("/admin/users")}?${p.toString()}`, { signal: args.signal });
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      const data = await res.json();
      return { rows: (data.users ?? []) as AdminUser[], count: (data.total ?? 0) as number };
    },
    [],
  );

  const { rows: users, loading, error, search, searchInput, setSearchInput, refetch } =
    useAdminList<AdminUser>({ fetcher, basePath: "/admin/settings", pageSize: 30 });

  useEffect(() => {
    setRoleOverrides({});
  }, [users]);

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

  // #536 (rbac-v1 §13.3, S14): send a seller's or courier's invite again; the list then shows the new result.
  const handleResendInvite = useCallback(
    async (u: AdminUser) => {
      setActionError(null);
      setActionNotice(null);
      setInviteSending(u.id);
      const res = await adminFetch(apiUrl(`/admin/users/${u.id}/resend-invite`), { method: "POST" });
      setInviteSending(null);
      if (res.ok) setActionNotice(t("Admin.Users.inviteResent"));
      else {
        const data = await res.json().catch(() => ({}));
        setActionError(t(userErrorKey(data.error)));
      }
      refetch();
    },
    [refetch, t],
  );

  const columns = useMemo(
    () =>
      createUsersColumns({
        t, callerId, roleOverrides, roleSaving, onRoleChange: handleRoleChange,
        inviteSending, onResendInvite: (u) => void handleResendInvite(u),
      }),
    [t, callerId, roleOverrides, roleSaving, handleRoleChange, inviteSending, handleResendInvite],
  );

  return (
    <div className="space-y-4">
      {actionError && (
        <Notice tone="danger" onDismiss={() => setActionError(null)}>{actionError}</Notice>
      )}
      {actionNotice && (
        <Notice tone="success" onDismiss={() => setActionNotice(null)}>{actionNotice}</Notice>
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
            colSpan={6}
            message={
              search
                ? t("Admin.Users.emptySearchState").replace("{query}", search)
                : t("Admin.Users.emptyState")
            }
          />
        }
      />
      <ConfirmDialog
        {...dialogProps}
        confirmLabel={t("Admin.Common.confirm")}
        cancelLabel={t("Admin.Common.cancel")}
      />
    </div>
  );
}

/** Settings -> Staff module: manages admin, seller (staff), and courier accounts (#404). */
export default function StaffSection() {
  const { t } = useI18n();
  const { userId: callerId } = useAdminRole();
  const [addStaffOpen, setAddStaffOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [invite, setInvite] = useState<"sent" | "failed" | null>(null);

  return (
    <Panel
      title={t("Admin.Settings.tabStaff")}
      action={
        <button
          type="button"
          onClick={() => setAddStaffOpen(true)}
          className={dButtonVariants()}
        >
          <UserPlus className="size-4" aria-hidden="true" />
          {t("Admin.Users.addStaff")}
        </button>
      }
    >
      {invite && (
        <Notice tone={invite === "sent" ? "success" : "warning"} onDismiss={() => setInvite(null)}>
          {t(invite === "sent" ? "Admin.Users.inviteSentOnAdd" : "Admin.Users.inviteFailedOnAdd")}
        </Notice>
      )}
      <StaffListView key={refreshKey} callerId={callerId} />
      <AddStaffModal
        open={addStaffOpen}
        onClose={() => setAddStaffOpen(false)}
        onCreated={(result) => {
          setInvite(result);
          setRefreshKey((k) => k + 1);
        }}
      />
    </Panel>
  );
}
