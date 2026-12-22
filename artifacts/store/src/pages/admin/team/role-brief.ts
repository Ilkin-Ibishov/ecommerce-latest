import type { Permission } from "@workspace/common";
import { NO_FEATURES, type AdminAccess } from "@/lib/admin-access";
import { fill } from "@/lib/i18n/fill";
import { SENSITIVE_KEYS } from "@/lib/team/permission-catalog";
import { MODULES, visibleModules } from "@/pages/admin/admin-layout/modules";

/**
 * #542 (mockup "Bu rolla işçi", S20): what an employee with these keys will see. Read from the same module map as
 * the menu (§9.5), so the summary and the real menu never disagree. Settings is the owner's and is left out of
 * "does not see"; the screen says so in its own line.
 */
export interface RoleBrief {
  /** Menu modules the role opens. */
  sees: SeenModule[];
  /** Menu module labels the role does not open (owner-only modules left out). */
  notSees: string[];
  sensitive: Permission[];
  /** money.view: cost and profit are visible (S6). */
  seesCost: boolean;
}

/**
 * A module in the menu. `onlyTabs` is set when the module's own page (its first tab) stays closed and the role opens
 * only other tabs inside it, e.g. a seller sees Customers only for its reviews tab. The role editor shows such a
 * module as "does not see", so the summary names those tabs instead of the whole module.
 */
export interface SeenModule {
  labelKey: string;
  onlyTabs?: string[];
}

export function accessFor(keys: readonly Permission[]): AdminAccess {
  return { role: "staff", storeRole: null, permissions: keys, features: NO_FEATURES, legacy: false };
}

export function roleBrief(keys: readonly Permission[]): RoleBrief {
  const visible = new Map(visibleModules(accessFor(keys)).map((m) => [m.key, m]));
  const teamModules = MODULES.filter((m) => !m.pinned);
  return {
    sees: teamModules.flatMap((m) => {
      const shown = visible.get(m.key);
      if (!shown) return [];
      const ownPageOpen = shown.tabs[0]?.href === m.tabs[0].href;
      return [ownPageOpen ? { labelKey: m.labelKey } : { labelKey: m.labelKey, onlyTabs: shown.tabs.map((tab) => tab.labelKey) }];
    }),
    notSees: teamModules.filter((m) => !visible.has(m.key)).map((m) => m.labelKey),
    sensitive: SENSITIVE_KEYS.filter((k) => keys.includes(k)),
    seesCost: keys.includes("money.view"),
  };
}

/** The "sees" list as text, e.g. "Till" or "Customers: only Reviews". */
export function seesLabels(t: (key: string) => string, brief: RoleBrief): string[] {
  return brief.sees.map((m) => (m.onlyTabs
    ? fill(t("Admin.Team.seesOnlyTabs"), { module: t(m.labelKey), tabs: m.onlyTabs.map((k) => t(k)).join(", ") })
    : t(m.labelKey)));
}
