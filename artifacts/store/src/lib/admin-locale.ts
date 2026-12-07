export const VALID_LOCALES = ["az", "ru", "en"] as const;
export const LOCALE_STORAGE_KEY = "admin-locale";
export const DEFAULT_LOCALE = "az";

export function getStoredLocale(): string {
  try {
    const stored = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored && (VALID_LOCALES as readonly string[]).includes(stored)) return stored;
  } catch { /* localStorage unavailable (private browsing) */ }
  return DEFAULT_LOCALE;
}
