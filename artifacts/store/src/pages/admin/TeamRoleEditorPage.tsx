import { useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useI18n } from "@/lib/i18n/context";
import { fill } from "@/lib/i18n/fill";
import { toastAdminSuccess } from "@/hooks/use-toast";
import { createStoreRole, saveStoreRole } from "@/lib/team/team-api";
import { diffKeys } from "@/lib/team/permission-catalog";
import { roleChangeLines } from "@/lib/team/role-changes";
import { permissionLabel, refusalMessage, templateLabel } from "@/lib/team/team-labels";
import { ROLE_NAME_MAX, teamAbilities } from "@/lib/team/team-rules";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { StickyActionBar } from "@/components/ui/sticky-action-bar";
import { PermissionEditor } from "@/pages/admin/team/PermissionEditor";
import { RoleChangeList } from "@/pages/admin/team/RoleChangeList";
import { RoleSummaryAside } from "@/pages/admin/team/RoleSummaryAside";
import { TemplatePicker } from "@/pages/admin/team/TemplatePicker";
import { useRoleDraft } from "@/pages/admin/team/useRoleDraft";
import { useStoreRoles } from "@/pages/admin/team/useStoreRoles";

const NAME_PROBLEM = { empty: "Admin.Team.nameEmpty", too_long: "Admin.Team.nameTooLong", taken: "Admin.Team.nameTaken" } as const;

/**
 * #542 (rbac-v1.md §8.1, §13.2, §14.3; S3, S16, S20, S25, S45; mockup "Rolun redaktəsi"): one role's permissions. The
 * owner edits while the role editor is on; everyone else with employees.view reads. A new role is created from a
 * template or another role, then saved with the edited keys. Saving a role with members first shows who is affected
 * and what changes (S20). On a phone the save bar stays at the bottom (S25).
 */
export default function TeamRoleEditorPage({ id }: { id?: string }) {
  const { t } = useI18n();
  const state = useAdminRole();
  const ability = teamAbilities(state);
  const [, navigate] = useLocation();
  const query = new URLSearchParams(useSearch());
  const target = { id, template: query.get("template"), from: query.get("from") };
  const isNew = !id;
  const { roles, loading, refusal } = useStoreRoles(ability.seeTeam);
  const draft = useRoleDraft(roles, !loading, target);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  if (isNew && !target.template && !target.from) {
    return ability.editRoles ? <TemplatePicker /> : <Notice tone="info">{t("Admin.Team.editorOff")}</Notice>;
  }
  const readOnly = !ability.editRoles;
  const back = { href: "/admin/team/roles", label: t("Admin.Team.backToRoles") };
  const notFound = !loading && !draft.source && (!target.template || draft.loadRefusal !== null);
  if (refusal || notFound) {
    return (
      <div className="space-y-4">
        <AdminPageHeader title={t("Admin.Nav.teamRoles")} back={back} />
        <Notice tone="danger">{refusal ? refusalMessage(t, refusal) : draft.loadRefusal ? refusalMessage(t, draft.loadRefusal) : t("Admin.Team.roleNotFound")}</Notice>
      </div>
    );
  }
  if (!draft.ready || !draft.source) return <Skeleton className="h-96 rounded-2xl" />;

  const source = draft.source;
  const members = source.kind === "role" ? source.role.members : [];
  const memberNames = members.map((m) => m.full_name || t("Admin.Users.noName")).join(", ");
  const lines = roleChangeLines(draft.sourceKeys, draft.keys);
  const name = draft.name.trim();

  const save = async () => {
    setConfirming(false);
    setError(null);
    setSaving(true);
    let roleId = source.kind === "role" ? source.role.id : null;
    if (!roleId) {
      const created = await createStoreRole(source.kind === "template" ? { name, template_key: source.template.key } : { name, source_role_id: source.role.id });
      if (!created.ok) {
        setSaving(false);
        setError(refusalMessage(t, created.refusal));
        return;
      }
      roleId = created.data.id;
    }
    const changed = diffKeys(draft.sourceKeys, draft.keys);
    const needsPut = source.kind === "role" || changed.added.length > 0 || changed.removed.length > 0;
    const saved = needsPut ? await saveStoreRole(roleId, { name, permissions: draft.keys }) : null;
    setSaving(false);
    if (saved && !saved.ok) {
      setError(refusalMessage(t, saved.refusal, { roleName: name }));
      // A new role exists already: continue on its own page, where saving again updates it.
      if (isNew) navigate(`/admin/team/roles/${roleId}`, { replace: true });
      return;
    }
    toastAdminSuccess(fill(t(isNew ? "Admin.Team.created" : "Admin.Team.saved"), { name }));
    navigate("/admin/team/roles");
  };
  const onSave = () => (source.kind === "role" && members.length > 0 && lines.length > 0 ? setConfirming(true) : void save());

  const sourceText = source.kind === "template"
    ? fill(t("Admin.Team.copiedFromTemplate"), { template: templateLabel(t, source.template.key) })
    : source.kind === "copy"
      ? fill(t("Admin.Team.copiedFromRole"), { role: source.role.name })
      : source.role.source_template_key ? fill(t("Admin.Team.fromTemplate"), { template: templateLabel(t, source.role.source_template_key) }) : "";
  const saveDisabled = saving || draft.nameProblem !== null;
  const buttons = (
    <>
      <Button type="button" variant="outline" className="max-md:flex-1" onClick={() => navigate("/admin/team/roles")}>{t("Admin.Common.cancel")}</Button>
      <Button type="button" className="max-md:flex-[2]" disabled={saveDisabled} onClick={onSave}>{isNew ? t("Admin.Team.create") : t("Admin.Team.save")}</Button>
    </>
  );
  const hint = draft.last && (draft.last.alsoAdded.length > 0 || draft.last.alsoRemoved.length > 0) && (
    <Notice tone="info">
      {draft.last.alsoAdded.length > 0 && fill(t("Admin.Team.hintAdded"), { list: draft.last.alsoAdded.map((k) => permissionLabel(t, k)).join(", ") })}
      {draft.last.alsoAdded.length > 0 && draft.last.alsoRemoved.length > 0 && " "}
      {draft.last.alsoRemoved.length > 0 && fill(t("Admin.Team.hintRemoved"), { list: draft.last.alsoRemoved.map((k) => permissionLabel(t, k)).join(", ") })}
    </Notice>
  );

  return (
    <div className="space-y-5">
      <AdminPageHeader title={isNew ? t("Admin.Team.newRole") : draft.name || t("Admin.Nav.teamRoles")} back={back} actions={!readOnly && <div className="hidden gap-2 md:flex">{buttons}</div>} />
      <Field
        label={t("Admin.Team.roleName")}
        hint={sourceText}
        error={!readOnly && draft.nameProblem ? fill(t(NAME_PROBLEM[draft.nameProblem]), { max: ROLE_NAME_MAX }) : undefined}
        className="max-w-md"
      >
        <Input value={draft.name} readOnly={readOnly} maxLength={ROLE_NAME_MAX + 20} onChange={(e) => draft.setName(e.target.value)} className="text-lg font-semibold" />
      </Field>
      {readOnly && <Notice tone="info">{state.isOwner ? t("Admin.Team.editorOff") : t("Admin.Team.readOnly")}</Notice>}
      {!readOnly && members.length > 0 && <Notice tone="info">{fill(t("Admin.Team.affects"), { count: members.length, names: memberNames })}</Notice>}
      {error && <Notice tone="danger" onDismiss={() => setError(null)}>{error}</Notice>}
      {hint}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="order-2 lg:order-1">
          <PermissionEditor keys={draft.keys} readOnly={readOnly} isOwner={state.isOwner} onChange={draft.apply} />
        </div>
        <div className="order-1 lg:order-2"><RoleSummaryAside keys={draft.keys} /></div>
      </div>
      {!readOnly && <StickyActionBar className="flex gap-2 md:hidden">{buttons}</StickyActionBar>}
      <ConfirmDialog
        open={confirming}
        title={fill(t("Admin.Team.saveTitle"), { name })}
        message={fill(t("Admin.Team.saveText"), { names: memberNames })}
        confirmLabel={t("Admin.Team.save")}
        cancelLabel={t("Admin.Common.cancel")}
        onConfirm={() => void save()}
        onCancel={() => setConfirming(false)}
      >
        <RoleChangeList lines={lines} />
      </ConfirmDialog>
    </div>
  );
}
