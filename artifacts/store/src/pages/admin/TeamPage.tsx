import { useCallback, useEffect, useMemo, useState } from "react";
import { UserPlus } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useAdminList } from "@/lib/hooks/useAdminList";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { useI18n } from "@/lib/i18n/context";
import { fill } from "@/lib/i18n/fill";
import { loadPlan } from "@/lib/admin-plan";
import { normalizeKeys } from "@/lib/team/permission-catalog";
import { assignmentFor, teamAbilities } from "@/lib/team/team-rules";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { AddStaffModal } from "@/components/admin/AddStaffModal";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { DataTable } from "@/components/admin/DataTable";
import { SearchInput } from "@/components/admin/SearchInput";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import type { AdminUser } from "@/components/admin/UserRoleControl";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { createMemberColumns, createMemberMobileRow, memberRoleLabel } from "@/pages/admin/team/member-columns";
import { RenameMemberDialog } from "@/pages/admin/team/RenameMemberDialog";
import { RoleBriefLines } from "@/pages/admin/team/RoleBriefLines";
import { useMemberActions } from "@/pages/admin/team/useMemberActions";
import { useStoreRoles, useTeamActor } from "@/pages/admin/team/useStoreRoles";

const BRIEF_KEY = { to_courier: "Admin.Team.changeToCourier", from_courier: "Admin.Team.changeFromCourier", same: "Admin.Team.changeNow" } as const;

/**
 * #542 (rbac-v1.md §11, §13.3, S14, S17–S25; mockup "İşçilər"): the team. Everyone with employees.view sees it;
 * employees.manage adds, removes, renames, resends invites and gives an existing role within §11.2. This page
 * replaces the Staff tab that lived in the owner-only Settings (#404), so there is one place to manage members.
 */
export default function TeamPage() {
  const { t } = useI18n();
  const state = useAdminRole();
  const ability = teamAbilities(state);
  const actor = useTeamActor();
  const { roles, reload: reloadRoles } = useStoreRoles(ability.seeTeam);
  const [addOpen, setAddOpen] = useState(false);
  const [invite, setInvite] = useState<"sent" | "failed" | null>(null);
  const [renaming, setRenaming] = useState<AdminUser | null>(null);
  const [seats, setSeats] = useState<{ used: number; limit: number | null } | null>(null);
  const { confirm, dialogProps } = useConfirm();
  const [briefFor, setBriefFor] = useState<ReturnType<typeof normalizeKeys> | "courier" | null>(null);

  const fetcher = useCallback(async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
    const p = new URLSearchParams({ page: String(args.offset / args.limit + 1), role: "team" });
    if (args.search) p.set("q", args.search);
    const res = await adminFetch(`${apiUrl("/admin/users")}?${p.toString()}`, { signal: args.signal });
    if (!res.ok) throw new Error(t("Admin.Team.loadError"));
    const data = await res.json();
    return { rows: (data.users ?? []) as AdminUser[], count: (data.total ?? 0) as number };
  }, [t]);
  const list = useAdminList<AdminUser>({ fetcher, basePath: "/admin/team", pageSize: 30 });
  const { refetch } = list;

  // S17: seats count sellers and couriers; the plan page is the owner's, so only the owner sees the line.
  const loadSeats = useCallback(() => {
    if (!state.isOwner) return;
    loadPlan().then((p) => setSeats({ used: p.usage.staff_seats ?? 0, limit: p.limits?.staff ?? null }), () => setSeats(null));
  }, [state.isOwner]);
  useEffect(loadSeats, [loadSeats]);

  const changed = useCallback(() => { refetch(); reloadRoles(); loadSeats(); }, [refetch, reloadRoles, loadSeats]);
  const actions = useMemberActions(changed);
  const seatsFull = seats !== null && seats.limit !== null && seats.used >= seats.limit;

  const onPick = useCallback((member: AdminUser, value: string) => {
    const a = assignmentFor(member, value);
    if (!a) return;
    const name = member.full_name || member.phone;
    const role = roles.find((r) => r.id === value);
    confirm({
      title: fill(t("Admin.Team.changeTitle"), {
        name, from: memberRoleLabel(t, member, roles), to: role ? memberRoleLabel(t, { ...member, role: "staff", store_role: role }, roles) : t("Admin.Team.courier"),
      }),
      message: t(BRIEF_KEY[a.message]),
      onConfirm: () => void actions.assign(member, a),
    });
    setBriefFor(role ? normalizeKeys(role.permissions) : "courier");
  }, [actions, confirm, roles, t]);

  const onRemove = useCallback((member: AdminUser) => {
    setBriefFor(null);
    confirm({
      title: fill(t("Admin.Team.removeTitle"), { name: member.full_name || member.phone }),
      message: t("Admin.Team.removeText"),
      destructive: true,
      onConfirm: () => void actions.remove(member),
    });
  }, [actions, confirm, t]);

  const memberOptions = useMemo(() => ({
    t, actor, roles, canManage: ability.manageMembers, busyId: actions.busyId, inviteSending: actions.inviteSending,
    onPick, onRename: setRenaming, onRemove, onResendInvite: (u: AdminUser) => void actions.resend(u), canSeeAudit: state.isOwner,
  }), [t, actor, roles, ability.manageMembers, actions, onPick, onRemove, state.isOwner]);
  const columns = useMemo(() => createMemberColumns(memberOptions), [memberOptions]);
  const mobileRow = useMemo(() => createMemberMobileRow(memberOptions, columns), [memberOptions, columns]);

  const pending = list.rows.filter((u) => u.role !== "admin" && !u.has_password);

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title={t("Admin.Nav.team")}
        subtitle={seats && seats.limit !== null
          ? `${fill(t("Admin.Team.seats"), { used: seats.used, limit: seats.limit })}. ${t("Admin.Team.membersSubtitle")}`
          : t("Admin.Team.membersSubtitle")}
        actions={ability.manageMembers && (
          <Button type="button" onClick={() => setAddOpen(true)} disabled={seatsFull}>
            <UserPlus aria-hidden="true" />
            {t("Admin.Users.addStaff")}
          </Button>
        )}
      />
      {seatsFull && seats && <Notice tone="danger">{fill(t("Admin.Team.seatsFull"), { used: seats.used, limit: seats.limit ?? 0 })}</Notice>}
      {ability.manageMembers && !state.isOwner && <Notice tone="info">{t("Admin.Team.managerNote")}</Notice>}
      {pending.length > 0 && (
        <Notice tone="warning">
          {fill(t("Admin.Team.pendingNote"), { count: pending.length, names: pending.map((u) => u.full_name || u.phone).join(", ") })}
        </Notice>
      )}
      {invite && (
        <Notice tone={invite === "sent" ? "success" : "warning"} onDismiss={() => setInvite(null)}>
          {t(invite === "sent" ? "Admin.Users.inviteSentOnAdd" : "Admin.Users.inviteFailedOnAdd")}
        </Notice>
      )}
      {actions.error && <Notice tone="danger" onDismiss={actions.clearError}>{actions.error}</Notice>}
      {actions.notice && <Notice tone="success" onDismiss={actions.clearNotice}>{actions.notice}</Notice>}
      <SearchInput value={list.searchInput} onChange={list.setSearchInput} placeholder={t("Admin.Users.searchPlaceholder")} debounceMs={0} />
      <DataTable<AdminUser>
        columns={columns}
        rows={list.rows}
        loading={list.loading}
        error={list.error}
        onRetry={refetch}
        getRowKey={(u) => u.id}
        mobileRow={mobileRow}
        empty={<TableEmptyState colSpan={4} message={list.search ? fill(t("Admin.Users.emptySearchState"), { query: list.search }) : t("Admin.Users.emptyState")} />}
      />
      <ConfirmDialog {...dialogProps} confirmLabel={dialogProps.destructive ? t("Admin.Team.remove") : t("Admin.Team.changeConfirm")} cancelLabel={t("Admin.Common.cancel")}>
        {briefFor && !dialogProps.destructive && <RoleBriefLines keys={briefFor} />}
      </ConfirmDialog>
      <RenameMemberDialog
        name={renaming ? renaming.full_name ?? "" : null}
        saving={renaming !== null && actions.busyId === renaming.id}
        error={null}
        onClose={() => setRenaming(null)}
        onSave={(fullName) => {
          const member = renaming;
          setRenaming(null);
          if (member) void actions.rename(member, fullName);
        }}
      />
      <AddStaffModal
        open={addOpen}
        roles={roles}
        actor={actor}
        onClose={() => setAddOpen(false)}
        onCreated={(result) => { setInvite(result); changed(); }}
      />
    </div>
  );
}
