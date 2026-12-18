import { createContext } from "react";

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
