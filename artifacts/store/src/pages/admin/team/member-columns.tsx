import { Lock } from "lucide-react";
import { Link } from "wouter";
import type { StoreRole } from "@workspace/api-client-react";
import type { Column } from "@/components/admin/DataTable";
import { TeamActivationCell } from "@/components/admin/TeamActivationCell";
import type { AdminUser } from "@/components/admin/UserRoleControl";
import { Button } from "@/components/ui/button";
import { fill } from "@/lib/i18n/fill";
import type { MessageKey } from "@/lib/i18n/messages";
import { roleDisplayName } from "@/lib/team/team-labels";
import { memberLock, pickerValue, type Actor, type MemberLock } from "@/lib/team/team-rules";
import { MemberRolePicker, pickerOptions } from "@/pages/admin/team/MemberRolePicker";

/**
 * #542 (mockup "İşçilər"; §11.1, §11.2, S21, S23, S24): the team table. On a phone DataTable turns each row into a
 * card (S25). The owner's row and rows this actor may not touch show the role as text with the reason.
 */
const LOCK_KEYS: Record<MemberLock, MessageKey> = {
  self: "Admin.Team.lock.self",
  owner: "Admin.Team.lock.owner",
  peer: "Admin.Team.lock.peer",
  stronger: "Admin.Team.lock.stronger",
  view_only: "Admin.Team.lock.view_only",
};

export interface MemberColumnsOptions {
  t: (key: string) => string;
  actor: Actor;
  roles: readonly StoreRole[];
  canManage: boolean;
  busyId: string | null;
  inviteSending: string | null;
  onPick: (member: AdminUser, value: string) => void;
  onRename: (member: AdminUser) => void;
  onRemove: (member: AdminUser) => void;
  onResendInvite: (member: AdminUser) => void;
  /** #654: the owner reads Kim nə etdi, so each member links to their own lines there. */
  canSeeAudit?: boolean;
}

export function memberRoleLabel(t: (key: string) => string, member: AdminUser, roles: readonly StoreRole[]): string {
  if (member.role === "admin") return t("Admin.Team.owner");
  if (member.role === "courier") return t("Admin.Team.courier");
  const role = roles.find((r) => r.id === member.store_role?.id);
  return role ? roleDisplayName(t, role) : member.store_role?.name ?? t("Admin.Team.noRole");
}

export function createMemberColumns(o: MemberColumnsOptions): Column<AdminUser>[] {
  const { t, actor, roles, canManage } = o;
  const lockOf = (u: AdminUser) => memberLock(actor, u, roles, canManage);
  return [
    {
      key: "member",
      header: t("Admin.Team.columnMember"),
      cell: (u) => (
        <div>
          <div className="font-medium text-foreground">
            {u.full_name || t("Admin.Users.noName")}
            {u.id === actor.userId && <span className="ml-1 text-xs font-normal text-muted-foreground">{t("Admin.Team.you")}</span>}
          </div>
          <div className="font-mono text-xs text-muted-foreground">{u.phone}</div>
          {o.canSeeAudit && (
            <Link href={`/admin/audit?actor=${encodeURIComponent(u.id)}`} className="d-link text-xs">
              {t("Admin.Team.activity")}
            </Link>
          )}
        </div>
      ),
    },
    {
      key: "role",
      header: t("Admin.Team.columnRole"),
      cell: (u) => {
        const lock = lockOf(u);
        const noRole = u.role === "staff" && !u.store_role;
        if (lock) {
          return (
            <div>
              <div className="inline-flex items-center gap-1.5 font-medium">
                {u.role === "admin" && <Lock className="size-3.5 text-muted-foreground" aria-hidden="true" />}
                {memberRoleLabel(t, u, roles)}
              </div>
              {lock !== "owner" && <div className="text-xs text-muted-foreground">{t(LOCK_KEYS[lock])}</div>}
            </div>
          );
        }
        const value = pickerValue(u);
        return (
          <div className="space-y-1">
            <MemberRolePicker
              label={fill(t("Admin.Team.roleOf"), { name: u.full_name || u.phone })}
              value={value}
              disabled={o.busyId === u.id}
              options={pickerOptions(t, actor, roles, { value, name: u.store_role?.name })}
              onChange={(v) => o.onPick(u, v)}
            />
            {noRole && <div className="text-xs text-destructive">{t("Admin.Team.noRole")}</div>}
          </div>
        );
      },
    },
    {
      key: "signin",
      header: t("Admin.Team.columnSignIn"),
      cell: (u) => (
        <TeamActivationCell
          user={u}
          t={t}
          sending={o.inviteSending === u.id}
          onResend={o.onResendInvite}
          canResend={lockOf(u) === null}
        />
      ),
    },
    {
      key: "actions",
      header: t("Admin.Team.columnActions"),
      align: "right",
      cell: (u) => lockOf(u) === null && (
        <div className="flex flex-wrap justify-end gap-1.5">
          <Button type="button" size="sm" variant="outline" disabled={o.busyId === u.id} onClick={() => o.onRename(u)}>
            {t("Admin.Team.rename")}
          </Button>
          <Button type="button" size="sm" variant="outlineDanger" disabled={o.busyId === u.id} onClick={() => o.onRemove(u)}>
            {t("Admin.Team.remove")}
          </Button>
        </div>
      ),
    },
  ];
}
