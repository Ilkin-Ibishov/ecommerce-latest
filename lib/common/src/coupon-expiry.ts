/**
 * A date-only coupon expiry (`YYYY-MM-DD`) means "valid through that whole day in Asia/Baku":
 * returns `23:59:59.999+04:00` of that day as an ISO UTC string (ORD-015).
 * Returns null when `trimmed` is not date-only, or is not a valid date (`2026-13-45`), so each caller
 * keeps its own rule for other input.
 */
export function dateOnlyToBakuEndOfDayIso(trimmed: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const end = new Date(`${trimmed}T23:59:59.999+04:00`);
  return Number.isNaN(end.getTime()) ? null : end.toISOString();
}
