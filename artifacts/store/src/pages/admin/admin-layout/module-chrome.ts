import { createContext } from "react";
import { activeRoute, visibleModules, type NavModule, type NavTab } from "./modules";

/**
 * NAV-1: lets a page's AdminPageHeader know the module header already shows its title. On a tab's own route the
 * header drops its h1 and portals its actions and subtitle into these two slots.
 */
export interface ModuleChrome {
  ownsTitle: boolean;
  actionsSlot: HTMLElement | null;
  subtitleSlot: HTMLElement | null;
}

export const ModuleChromeContext = createContext<ModuleChrome>({ ownsTitle: false, actionsSlot: null, subtitleSlot: null });

export interface HeaderRoute {
  module: NavModule;
  tab: NavTab;
  /** True on the tab's own route (not a detail page below it). */
  own: boolean;
}

/** The module header's state for a path, or null when there is none (Bu gün, unknown paths). */
export function headerRoute(location: string, role: string | null): HeaderRoute | null {
  const route = activeRoute(location, visibleModules(role));
  if (!route || route.module.key === "today") return null;
  const path = location.split(/[?#]/)[0].replace(/(.)\/$/, "$1");
  return { ...route, own: path === route.tab.href };
}
