import { useEffect, useMemo, useState } from "react";
import type { Permission } from "@workspace/common";
import type { RoleTemplate, StoreRole } from "@workspace/api-client-react";
import { useI18n } from "@/lib/i18n/context";
import { fill } from "@/lib/i18n/fill";
import { listRoleTemplates, type TeamRefusal } from "@/lib/team/team-api";
import { normalizeKeys, type KeyChange } from "@/lib/team/permission-catalog";
import { freeRoleName, roleNameProblem } from "@/lib/team/team-rules";
import { roleDisplayName, templateLabel } from "@/lib/team/team-labels";

export type DraftSource =
  | { kind: "role"; role: StoreRole }
  | { kind: "template"; template: RoleTemplate }
  | { kind: "copy"; role: StoreRole };

/**
 * #542 (S16, S45): the role being edited. An existing role starts from its own keys; a new one from a template or
 * from another role (a copy, named "<name> (kopya)"). The keys only change through the closed-set rules.
 */
export function useRoleDraft(roles: readonly StoreRole[], rolesLoaded: boolean, target: { id?: string; template?: string | null; from?: string | null }) {
  const { t } = useI18n();
  const [templates, setTemplates] = useState<RoleTemplate[] | null>(null);
  const [loadRefusal, setLoadRefusal] = useState<TeamRefusal | null>(null);
  const [name, setName] = useState("");
  const [keys, setKeys] = useState<Permission[]>([]);
  const [last, setLast] = useState<KeyChange | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!target.template) return;
    let live = true;
    void listRoleTemplates().then((r) => {
      if (!live) return;
      if (r.ok) setTemplates(r.data);
      else setLoadRefusal(r.refusal);
    });
    return () => { live = false; };
  }, [target.template]);

  const source: DraftSource | null = useMemo(() => {
    if (target.id) {
      const role = roles.find((r) => r.id === target.id);
      return role ? { kind: "role", role } : null;
    }
    if (target.from) {
      const role = roles.find((r) => r.id === target.from);
      return role ? { kind: "copy", role } : null;
    }
    const template = templates?.find((x) => x.key === target.template);
    return template ? { kind: "template", template } : null;
  }, [roles, target.from, target.id, target.template, templates]);

  // Start once: later reloads of the role list must not overwrite what the owner is editing.
  useEffect(() => {
    if (ready || !source || !rolesLoaded) return;
    if (source.kind === "template") {
      setName(freeRoleName(roles, templateLabel(t, source.template.key)));
      setKeys(normalizeKeys(source.template.permissions));
    } else {
      const base = roleDisplayName(t, source.role);
      setName(source.kind === "copy" ? freeRoleName(roles, fill(t("Admin.Team.copySuffix"), { name: base })) : source.role.name);
      setKeys(normalizeKeys(source.role.permissions));
    }
    setReady(true);
  }, [ready, roles, rolesLoaded, source, t]);

  const sourceKeys = useMemo(
    () => (source ? normalizeKeys(source.kind === "template" ? source.template.permissions : source.role.permissions) : []),
    [source],
  );
  const exceptId = source?.kind === "role" ? source.role.id : null;
  const nameProblem = roleNameProblem(roles, name, exceptId);

  return {
    source, sourceKeys, ready, loadRefusal, name, setName, keys, nameProblem, last,
    apply: (change: KeyChange) => { setKeys(change.keys); setLast(change); },
  };
}
