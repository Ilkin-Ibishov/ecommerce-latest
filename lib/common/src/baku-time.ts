/**
 * Current Asia/Baku wall-clock date/time helpers (UTC+4, no daylight saving).
 * Shared by the API server and the storefront/admin UI so browser/server TZ changes nothing.
 */
export const SHOP_TIMEZONE = "Asia/Baku";
export const SHOP_UTC_OFFSET_MINUTES = 240;

const DAY_MS = 86_400_000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function bakuNow(now: Date = new Date()): { day: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: SHOP_TIMEZONE,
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

/** The calendar day `days` after a "YYYY-MM-DD" day. The day is already Asia/Baku, so no time zone is involved. */
export function addCalendarDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** This week in Baku, Monday to Sunday (G-S4-6). */
export function bakuWeek(nowMs: number): { from: string; to: string } {
  const bakuMidnight = Math.floor((nowMs + SHOP_UTC_OFFSET_MINUTES * 60_000) / DAY_MS) * DAY_MS;
  const weekday = (new Date(bakuMidnight).getUTCDay() + 6) % 7; // Monday = 0
  const monday = bakuMidnight - weekday * DAY_MS;
  return { from: isoDay(monday), to: isoDay(monday + 6 * DAY_MS) };
}

/** Start/end bounds for a bare YYYY-MM-DD shop day in Asia/Baku (+04:00). */
export const bakuDayStart = (v: string): string => (DATE_ONLY.test(v) ? `${v}T00:00:00+04:00` : v);
export const bakuDayEnd = (v: string): string => (DATE_ONLY.test(v) ? `${v}T23:59:59.999999+04:00` : v);
