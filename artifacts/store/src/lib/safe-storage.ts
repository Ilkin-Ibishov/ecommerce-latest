/**
 * The only place that parses JSON kept in the browser (invariant `stored-json-goes-through-safe-storage`).
 * A later deploy may change a shape, and nobody can ask every customer to clear their browser: a value that
 * cannot be read or does not fit is removed and reads as "nothing stored".
 */
type Area = "local" | "session";

const storageOf = (area: Area): Storage => (area === "local" ? window.localStorage : window.sessionStorage);

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function readStored<T>(key: string, validate: (value: unknown) => value is T, area: Area = "local"): T | null {
  try {
    const raw = storageOf(area).getItem(key);
    if (raw !== null) {
      const value: unknown = JSON.parse(raw);
      if (validate(value)) return value;
      removeStored(key, area);
    }
  } catch {
    removeStored(key, area);
  }
  return null;
}

/** A full or blocked storage (private mode) only means the value does not survive a reload. */
export function writeStored(key: string, value: unknown, area: Area = "local"): void {
  try {
    storageOf(area).setItem(key, JSON.stringify(value));
  } catch { /* nothing to do */ }
}

export function removeStored(key: string, area: Area = "local"): void {
  try {
    storageOf(area).removeItem(key);
  } catch { /* storage unavailable */ }
}
