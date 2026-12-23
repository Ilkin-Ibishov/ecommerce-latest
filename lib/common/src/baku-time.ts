/**
 * Current Asia/Baku wall-clock date/time helpers (UTC+4, no daylight saving).
 * Shared by the API server and the storefront/admin UI so browser/server TZ changes nothing.
 */
export function bakuNow(now: Date = new Date()): { day: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Baku",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return { day: `${get("year")}-${get("month")}-${get("day")}`, time: `${hour}:${get("minute")}` };
}

/** Current calendar date (YYYY-MM-DD) in Asia/Baku. */
export function bakuTodayIso(now: Date = new Date()): string {
  return bakuNow(now).day;
}
