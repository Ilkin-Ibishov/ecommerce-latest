// Chrome ships no Azerbaijani dates: Intl prints "M12 24, Thu" for az-AZ there. Node and Firefox have them, so a test
// that only runs in Node does not show the fault. Azerbaijani names are written out here instead.

import { dateLocaleFor } from "./format-date";

export const AZ_MONTHS = [
  "yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avqust", "sentyabr", "oktyabr", "noyabr", "dekabr",
] as const;

/** Sunday first, as in Date.getDay(). */
export const AZ_WEEKDAYS = [
  "bazar", "bazar ertəsi", "çərşənbə axşamı", "çərşənbə", "cümə axşamı", "cümə", "şənbə",
] as const;

export interface DisplayDateOptions {
  /** Include 4-digit year (default false). */
  year?: boolean;
  /** Include 24-hour HH:mm time (default false). */
  time?: boolean;
  /** Use short month name for non-az locales (default false). */
  shortMonth?: boolean;
}

/**
 * Formats a date for storefront and platform UI without relying on Chrome's missing az-AZ ICU month names.
 * Examples in az: "24 dekabr", "24 dekabr 2026", "24 dekabr 2026, 13:19".
 */
export function formatDisplayDate(
  value: string | number | Date | null | undefined,
  locale: string,
  options: DisplayDateOptions = {},
): string {
  if (value === null || value === undefined || value === "") return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "—";

  const { year = false, time = false, shortMonth = false } = options;

  if (locale === "az") {
    const base = `${d.getDate()} ${AZ_MONTHS[d.getMonth()]}${year ? ` ${d.getFullYear()}` : ""}`;
    if (!time) return base;
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${base}, ${hh}:${mm}`;
  }

  const fmtOpts: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: shortMonth ? "short" : "long",
    ...(year ? { year: "numeric" } : {}),
    ...(time ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
  };

  // Match delivery-time.ts (en-GB -> "24 December") so created and delivery dates share one day-month order.
  const intlLocale = locale === "en" ? "en-GB" : dateLocaleFor(locale);

  try {
    return new Intl.DateTimeFormat(intlLocale, fmtOpts).format(d);
  } catch {
    return new Intl.DateTimeFormat("en-GB", fmtOpts).format(d);
  }
}
