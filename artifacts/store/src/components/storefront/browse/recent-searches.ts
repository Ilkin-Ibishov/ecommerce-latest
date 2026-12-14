/** Last searches on this device only (MShopSearch board, "Son axtarışlar"). Nothing leaves the browser. */
const KEY = "satio.recentSearches";
const MAX = 6;

export function readRecentSearches(): string[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string").slice(0, MAX) : [];
  } catch {
    return [];
  }
}

export function rememberSearch(q: string): string[] {
  const term = q.trim();
  if (!term) return readRecentSearches();
  const next = [term, ...readRecentSearches().filter((v) => v.toLowerCase() !== term.toLowerCase())].slice(0, MAX);
  try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode: keep in memory only */ }
  return next;
}

export function clearRecentSearches(): void {
  try { window.localStorage.removeItem(KEY); } catch { /* nothing stored */ }
}
