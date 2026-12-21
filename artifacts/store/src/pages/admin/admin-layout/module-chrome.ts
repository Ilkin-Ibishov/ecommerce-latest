import type { AdminAccess } from "@/lib/admin-access";
import { activeRouteFor, routePath, type NavModule, type NavTab } from "./modules";

export interface HeaderRoute {
  module: NavModule;
  tab: NavTab;
  /** True on the tab's own route (not a detail page below it). */
  own: boolean;
}

/** The module header's state for a path, or null when there is none (Bu gün, unknown paths). */
export function headerRoute(location: string, access: AdminAccess): HeaderRoute | null {
  const route = activeRouteFor(location, access);
  if (!route || route.module.key === "today") return null;
  const path = routePath(location);
  return { ...route, own: path === route.tab.href };
}
