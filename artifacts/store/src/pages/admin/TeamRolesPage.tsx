import { useCallback, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { Lock, Plus } from "lucide-react";
import type { StoreRole } from "@workspace/api-client-react";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { useI18n } from "@/lib/i18n/context";
import { fill } from "@/lib/i18n/fill";
import { deleteStoreRole } from "@/lib/team/team-api";
import { SENSITIVE_KEYS } from "@/lib/team/permission-catalog";
import { refusalMessage, roleDisplayName, templateLabel } from "@/lib/team/team-labels";
import { ROLE_LIMIT, roleLimitReached, teamAbilities } from "@/lib/team/team-rules";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useStoreRoles } from "@/pages/admin/team/useStoreRoles";

/** The "in use" sentence for a role with members (S15): names them so the owner knows whom to move first. */
export function inUseMessage(t: (k: string) => string, role: StoreRole): string {
  return `${fill(t("Admin.Team.inUseTitle"), { name: roleDisplayName(t, role) })}. ${fill(t("Admin.Team.inUseText"), {
    count: role.member_count, names: role.members.map((m) => m.full_name || t("Admin.Users.noName")).join(", "),
  })}`;
}

/**
 * #542 (rbac-v1.md §11.1, §13.2, §14.3; S3, S15, S16, S27, S33; mockup "Rollar"): the store's roles. Everyone with
 * employees.view reads them; only the owner, with the role editor on, creates, copies and deletes. The default role
 * and a role with members cannot be deleted.
 */
export default function TeamRolesPage() {
  const { t } = useI18n();
  const state = useAdminRole();
  const ability = teamAbilities(state);
  const [, navigate] = useLocation();
  const { roles, loading, refusal, reload } = useStoreRoles(ability.seeTeam);
  const [message, setMessage] = useState<{ tone: "danger" | "success"; text: string } | null>(null);
  const { confirm, dialogProps } = useConfirm();

  const startNew = useCallback((query: string) => {
    if (roleLimitReached(roles)) {
      setMessage({ tone: "danger", text: `${t("Admin.Team.limitTitle")}. ${fill(t("Admin.Team.limitText"), { limit: ROLE_LIMIT })}` });
      return;
    }
    navigate(`/admin/team/roles/new${query}`);
  }, [navigate, roles, t]);

  const onDelete = useCallback((role: StoreRole) => {
    setMessage(null);
    if (role.member_count > 0) {
      setMessage({ tone: "danger", text: inUseMessage(t, role) });
      return;
    }
    const name = roleDisplayName(t, role);
    confirm({
      title: fill(t("Admin.Team.deleteTitle"), { name }),
      message: t("Admin.Team.deleteText"),
      destructive: true,
      onConfirm: () => {
        void deleteStoreRole(role.id).then((result) => {
          setMessage(result.ok
            ? { tone: "success", text: t("Admin.Team.deleted") }
            : { tone: "danger", text: refusalMessage(t, result.refusal, { roleName: name }) });
          reload();
        });
      },
    });
  }, [confirm, reload, t]);

  const columns = useMemo<Column<StoreRole>[]>(() => [
    {
      key: "name",
      header: t("Admin.Team.columnRoleName"),
      cell: (r) => (
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/admin/team/roles/${r.id}`} className="font-medium text-foreground hover:underline">{roleDisplayName(t, r)}</Link>
          {r.is_default && <Badge variant="neutral">{t("Admin.Team.defaultRole")}</Badge>}
        </div>
      ),
    },
    {
      key: "template",
      header: t("Admin.Team.columnTemplate"),
      className: "text-muted-foreground",
      cell: (r) => (r.source_template_key ? fill(t("Admin.Team.fromTemplate"), { template: templateLabel(t, r.source_template_key) }) : "—"),
    },
    {
      key: "sensitive",
      header: t("Admin.Team.columnSensitive"),
      cell: (r) => {
        const n = r.permissions.filter((k) => (SENSITIVE_KEYS as readonly string[]).includes(k)).length;
        return n ? fill(t("Admin.Team.sensitiveCount"), { count: n }) : t("Admin.Team.none");
      },
    },
    {
      key: "members",
      header: t("Admin.Team.columnMembers"),
      cell: (r) => (r.member_count ? fill(t("Admin.Team.membersCount"), { count: r.member_count }) : t("Admin.Team.nobody")),
    },
    {
      key: "actions",
      header: "",
      label: t("Admin.Team.columnActions"),
      align: "right",
      cell: (r) => (
        <div className="flex flex-wrap justify-end gap-1.5">
          <Button type="button" size="sm" variant="outline" onClick={() => navigate(`/admin/team/roles/${r.id}`)}>
            {ability.editRoles ? t("Admin.Team.edit") : t("Admin.Team.open")}
          </Button>
          {ability.editRoles && (
            <>
              <Button type="button" size="sm" variant="outline" onClick={() => startNew(`?from=${encodeURIComponent(r.id)}`)}>
                {t("Admin.Team.copy")}
              </Button>
              {!r.is_default && (
                <Button type="button" size="sm" variant="outlineDanger" onClick={() => onDelete(r)}>{t("Admin.Team.delete")}</Button>
              )}
            </>
          )}
        </div>
      ),
    },
  ], [ability.editRoles, navigate, onDelete, startNew, t]);

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title={t("Admin.Nav.teamRoles")}
        subtitle={ability.editRoles ? t("Admin.Team.rolesIntroOwner") : t("Admin.Team.rolesIntroReadOnly")}
        actions={ability.editRoles && (
          <Button type="button" onClick={() => startNew("")}>
            <Plus aria-hidden="true" />
            {t("Admin.Team.newRole")}
          </Button>
        )}
      />
      {state.isOwner && !ability.roleEditorOn && <Notice tone="info">{t("Admin.Team.editorOff")}</Notice>}
      {message && <Notice tone={message.tone} onDismiss={() => setMessage(null)}>{message.text}</Notice>}
      <DataTable<StoreRole>
        columns={columns}
        rows={roles}
        loading={loading}
        error={refusal ? refusalMessage(t, refusal) : null}
        onRetry={reload}
        getRowKey={(r) => r.id}
        empty={<TableEmptyState colSpan={5} message={t("Admin.Team.nobody")} />}
      />
      <section aria-labelledby="system-roles" className="space-y-3 pt-4">
        <div>
          <h2 id="system-roles" className="text-base font-semibold">{t("Admin.Team.systemRoles")}</h2>
          <p className="text-[13px] text-muted-foreground">{t("Admin.Team.systemRolesText")}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            { name: t("Admin.Team.owner"), text: t("Admin.Team.ownerRoleText") },
            { name: t("Admin.Team.courier"), text: t("Admin.Team.courierRoleText") },
          ].map((card) => (
            <div key={card.name} className="flex items-start gap-3 rounded-2xl border border-border p-4">
              <Lock className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div>
                <div className="font-semibold">{card.name}</div>
                <div className="text-[13px] leading-snug text-muted-foreground">{card.text}</div>
              </div>
            </div>
          ))}
        </div>
      </section>
      <ConfirmDialog {...dialogProps} confirmLabel={t("Admin.Team.delete")} cancelLabel={t("Admin.Common.cancel")} />
    </div>
  );
}
