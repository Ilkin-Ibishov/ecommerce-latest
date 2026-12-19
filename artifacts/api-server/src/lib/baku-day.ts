/**
 * Bounds for a timestamp filter from what a date picker sends. A bare `YYYY-MM-DD` means that whole shop day
 * (Asia/Baku, UTC+4, no daylight saving), the last day included; anything else goes to Postgres as it is.
 */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export const bakuDayStart = (v: string): string => (DATE_ONLY.test(v) ? `${v}T00:00:00+04:00` : v);
export const bakuDayEnd = (v: string): string => (DATE_ONLY.test(v) ? `${v}T23:59:59.999999+04:00` : v);
