import type { LucideIcon } from "lucide-react";
import type { AdminAccess } from "@/lib/admin-access";
import { PALETTE_EXTRAS, canSee, visibleModules } from "./modules";
import { visibleQuickActions } from "./nav-actions";
import type { PaletteEntry } from "./PaletteRow";

/** One palette entry for a page: its link, icon, name and the group hint. */
function pageEntry(href: string, icon: LucideIcon, label: string, hint: string): PaletteEntry {
  return { id: `page:${href}`, kind: "page", href, icon, label, hint };
}

/** Quick actions, then every page the user can open: each tab of each module, plus the pages left out of the menu. */
export function paletteEntries(access: AdminAccess, t: (key: string) => string): PaletteEntry[] {
  const actions: PaletteEntry[] = visibleQuickActions(access).map((a) => ({
    id: `act:${a.id}`, kind: "action", href: a.href, icon: a.icon, label: t(a.titleKey), hint: t(a.subKey),
  }));
  const pages = new Map<string, PaletteEntry>();
  for (const m of visibleModules(access)) {
    for (const tab of m.tabs) {
      pages.set(tab.href, pageEntry(tab.href, m.icon, t(tab.labelKey), t(m.labelKey)));
    }
  }
  for (const extra of PALETTE_EXTRAS) {
    if (canSee(access, extra) && !pages.has(extra.href)) {
      pages.set(extra.href, pageEntry(extra.href, extra.icon, t(extra.labelKey), ""));
    }
  }
  return [...actions, ...pages.values()];
}
