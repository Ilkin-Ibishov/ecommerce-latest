/**
 * One way to show an amount of money in the admin and the till: two decimals and the code "AZN"
 * ("12.50 AZN", "-3.00 AZN"); thousands are grouped by a no-break space ("11 357.50 AZN", Pul audit 2026-12-24),
 * so 4-5 digit amounts read at a glance on a phone and never wrap. 77 of the 85 hand-written `toFixed(2)` amounts use this form today.
 *
 * Input may be a number or a numeric string, because Postgres `numeric` columns arrive as strings.
 * Anything that is not a finite number (null, undefined, "", "abc", NaN, Infinity) gives the empty
 * marker instead of "NaN AZN", so a missing value never looks like a real amount.
 */
export const MONEY_EMPTY = "—";

const DECIMAL = /^\s*[+-]?(\d+\.?\d*|\.\d+)\s*$/;

export function toAmount(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  // Only plain decimals: Number() would also take "0x10", "0b11" or "1e3", which are not amounts.
  if (typeof value === "string" && !DECIMAL.test(value)) return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export function formatAmount(value: number | string | null | undefined): string {
  const n = toAmount(value);
  if (n === null) return MONEY_EMPTY;
  // Round half away from zero on the qəpik, and never print "-0.00".
  // toPrecision(15) drops float noise first, so 1.005 (stored as 1.00499…) rounds to 1.01.
  const cents = Math.round(Number((Math.abs(n) * 100).toPrecision(15)));
  const sign = n < 0 && cents !== 0 ? "-" : "";
  return `${sign}${groupThousands((cents / 100).toFixed(2))}`;
}

export function formatAzn(value: number | string | null | undefined): string {
  const formatted = formatAmount(value);
  return formatted === MONEY_EMPTY ? MONEY_EMPTY : `${formatted} AZN`;
}

/** Thousands separator for display: a no-break space between groups of three ("1234567.89" → "1 234 567.89"). */
export const THOUSANDS_SEP = "\u00a0";

function groupThousands(fixed: string): string {
  const [whole, frac] = fixed.split(".");
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, THOUSANDS_SEP)}.${frac}`;
}
