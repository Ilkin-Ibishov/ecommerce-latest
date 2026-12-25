// #618: Calendar days in Asia/Baku since a pending order was placed (`created_at`).
// Device clock time zone never changes the day boundary.

const BAKU_TZ = "Asia/Baku";
const MS_PER_DAY = 86_400_000;

const bakuDateParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: BAKU_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** UTC midnight timestamp for the calendar day of `instant` in Asia/Baku. */
function bakuDayMs(instant: Date): number {
  const parts = bakuDateParts.formatToParts(instant);
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  const day = Number(parts.find((p) => p.type === "day")?.value);
  return Date.UTC(year, month - 1, day);
}

/**
 * Number of calendar days in Asia/Baku between `createdAt` and `now`.
 * Returns `0` for today (including minor clock skew where `createdAt` is slightly ahead),
 * `N >= 1` for earlier Baku calendar days, or `null` if `createdAt` is invalid.
 */
export function pendingOrderAgeDays(
  createdAt: string | number | Date | null | undefined,
  now: Date = new Date(),
): number | null {
  if (createdAt === null || createdAt === undefined || createdAt === "") return null;
  const created = new Date(createdAt);
  if (Number.isNaN(created.getTime()) || Number.isNaN(now.getTime())) return null;
  const diffDays = Math.round((bakuDayMs(now) - bakuDayMs(created)) / MS_PER_DAY);
  return diffDays > 0 ? diffDays : 0;
}
