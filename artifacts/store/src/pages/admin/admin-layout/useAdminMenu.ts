import { useCallback, useState } from "react";

export const MENU_STORAGE_KEY = "admin-sidebar";
export type MenuPref = "shown" | "hidden";

export function readMenuPref(): MenuPref {
  try {
    return localStorage.getItem(MENU_STORAGE_KEY) === "hidden" ? "hidden" : "shown";
  } catch {
    return "shown";
  }
}

function saveMenuPref(pref: MenuPref): void {
  try {
    localStorage.setItem(MENU_STORAGE_KEY, pref);
  } catch { /* localStorage unavailable (private browsing) */ }
}

export function isTillPage(location: string): boolean {
  return location === "/admin/counter" || location === "/admin/counter/";
}

/**
 * Desktop/tablet visibility for the admin left sidebar (#616).
 * Ordinary pages persist the user's choice in localStorage (`admin-sidebar`).
 * The till page (`/admin/counter`) always opens hidden, lets the user open the menu
 * for that visit without writing to storage, and resets before the first paint when entered again.
 */
export function useAdminMenu(location: string, isMobile: boolean) {
  const [pref, setPref] = useState<MenuPref>(readMenuPref);
  const isTill = isTillPage(location);
  const [prevIsTill, setPrevIsTill] = useState(isTill);
  const [tillOpen, setTillOpen] = useState(false);

  if (isTill !== prevIsTill) {
    setPrevIsTill(isTill);
    if (isTill) setTillOpen(false);
  }

  const effectiveTillOpen = isTill && prevIsTill && tillOpen;
  const hidden = !isMobile && (isTill ? !effectiveTillOpen : pref === "hidden");

  const toggle = useCallback(() => {
    if (isTill) {
      setTillOpen((open) => !open);
      return;
    }
    const next: MenuPref = pref === "hidden" ? "shown" : "hidden";
    setPref(next);
    saveMenuPref(next);
  }, [isTill, pref]);

  return { hidden, toggle, isTill };
}
