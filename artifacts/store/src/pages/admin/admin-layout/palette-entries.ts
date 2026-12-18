import { PALETTE_EXTRAS, canSee, visibleModules } from "./modules";
import { visibleQuickActions } from "./nav-actions";
import type { PaletteEntry } from "./PaletteRow";

/** Quick actions, then every page the role can open: each tab of each module, plus the pages left out of the menu. */
export function paletteEntries(userRole: string | null, t: (key: string) => string): PaletteEntry[] {
  const actions: PaletteEntry[] = visibleQuickActions(userRole).map((a) => ({
    id: `act:${a.id}`, kind: "action", href: a.href, icon: a.icon, label: t(a.titleKey), hint: t(a.subKey),
  }));
  const pages = new Map<string, PaletteEntry>();
  for (const m of visibleModules(userRole)) {
    for (const tab of m.tabs) {
      pages.set(tab.href, { id: `page:${tab.href}`, kind: "page", href: tab.href, icon: m.icon, label: t(tab.labelKey), hint: t(m.labelKey) });
    }
  }
  for (const extra of PALETTE_EXTRAS) {
    if (canSee(userRole, extra) && !pages.has(extra.href)) {
      pages.set(extra.href, { id: `page:${extra.href}`, kind: "page", href: extra.href, icon: extra.icon, label: t(extra.labelKey), hint: "" });
    }
  }
  return [...actions, ...pages.values()];
}
