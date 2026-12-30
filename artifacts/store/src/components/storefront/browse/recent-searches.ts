import { readStored, removeStored, writeStored } from "@/lib/safe-storage";

/** Last searches on this device only (MShopSearch board, "Son axtarışlar"). Nothing leaves the browser. */
const KEY = "satio.recentSearches";
const MAX = 6;

export function readRecentSearches(): string[] {
  const list = readStored(KEY, (v): v is unknown[] => Array.isArray(v)) ?? [];
  return list.filter((v): v is string => typeof v === "string").slice(0, MAX);
}

export function rememberSearch(q: string): string[] {
  const term = q.trim();
  if (!term) return readRecentSearches();
  const next = [term, ...readRecentSearches().filter((v) => v.toLowerCase() !== term.toLowerCase())].slice(0, MAX);
  writeStored(KEY, next);
  return next;
}

export function clearRecentSearches(): void {
  removeStored(KEY);
}
