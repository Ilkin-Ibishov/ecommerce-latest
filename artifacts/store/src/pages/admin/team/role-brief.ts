import type { Permission } from "@workspace/common";
import { NO_FEATURES, type AdminAccess } from "@/lib/admin-access";
import { SENSITIVE_KEYS } from "@/lib/team/permission-catalog";
import { MODULES, visibleModules } from "@/pages/admin/admin-layout/modules";

/**
 * #542 (mockup "Bu rolla işçi", S20): what an employee with these keys will see. Read from the same module map as
 * the menu (§9.5), so the summary and the real menu never disagree. Settings is the owner's and is left out of
 * "does not see"; the screen says so in its own line.
 */
export interface RoleBrief {
  /** Menu module labels the role opens. */
  sees: string[];
  /** Menu module labels the role does not open (owner-only modules left out). */
  notSees: string[];
  sensitive: Permission[];
  /** money.view: cost and profit are visible (S6). */
  seesCost: boolean;
}

export function accessFor(keys: readonly Permission[]): AdminAccess {
  return { role: "staff", storeRole: null, permissions: keys, features: NO_FEATURES, legacy: false };
}

export function roleBrief(keys: readonly Permission[]): RoleBrief {
  const visible = new Set(visibleModules(accessFor(keys)).map((m) => m.key));
  const teamModules = MODULES.filter((m) => !m.pinned);
  return {
    sees: teamModules.filter((m) => visible.has(m.key)).map((m) => m.labelKey),
    notSees: teamModules.filter((m) => !visible.has(m.key)).map((m) => m.labelKey),
    sensitive: SENSITIVE_KEYS.filter((k) => keys.includes(k)),
    seesCost: keys.includes("money.view"),
  };
}
