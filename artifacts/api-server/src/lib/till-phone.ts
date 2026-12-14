// S6 till customers: one form for a phone typed at the till (docs/archive/design-notes/s6-till-payments.md §4).
/**
 * A phone as typed at the till, in one form so one person cannot be added twice (S6 audit m7): separators go,
 * "00" becomes "+", and an Azerbaijani number typed locally ("050 111 22 33", "50 111 22 33") or without the plus
 * ("994501112233") becomes "+994501112233". Other numbers keep their digits.
 */
export function normalisePhone(p: string): string {
  const s = p.replace(/[\s\-().]/g, "").replace(/^00/, "+");
  if (/^0[1-9][0-9]{8}$/.test(s)) return `+994${s.slice(1)}`;
  if (/^[1-9][0-9]{8}$/.test(s)) return `+994${s}`;
  if (/^994[0-9]{9}$/.test(s)) return `+${s}`;
  return s;
}
/** Digits a search for a phone matches on: without separators, a leading plus, 994 or 0. */
export const phoneDigits = (p: string): string => p.replace(/\D/g, "").replace(/^(994|0+)/, "");
