/**
 * Canonical Azerbaijan phone validation & normalization shared by the API server and storefront/admin UI.
 */

// Azerbaijani mobile prefixes (Azercell 10, 50, 51; Bakcell 55, 99; Nar 70, 77; Naxtel 60).
export const AZ_MOBILE_PREFIXES: ReadonlySet<string> = new Set([
  "10",
  "50",
  "51",
  "55",
  "60",
  "70",
  "77",
  "99",
]);

/** True for a canonical `+994XXXXXXXXX` Azerbaijan number. */
export function validateAzPhone(phone: string): boolean {
  return /^\+994\d{9}$/.test(phone);
}

/** True for a canonical `+994` number on an Azerbaijani mobile prefix. */
export function isAzMobile(phone: string): boolean {
  return validateAzPhone(phone) && AZ_MOBILE_PREFIXES.has(phone.slice(4, 6));
}

/**
 * Normalize a phone number to canonical Azerbaijan form `+994XXXXXXXXX`.
 * Pure and idempotent: strips non-digits, optional `994` country prefix, and a single leading `0`.
 */
export function normalizeAzPhone(phone: string): string {
  let digits = (phone ?? "").replace(/\D/g, "");
  if (digits.startsWith("994")) digits = digits.slice(3);
  if (digits.startsWith("0")) digits = digits.slice(1);
  return `+994${digits}`;
}

/** Format a user-typed phone field toward canonical `+994` form without forcing `+994` on empty input. */
export function formatAzPhoneInput(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.startsWith("994")) return `+${digits}`;
  if (digits.startsWith("0")) return `+994${digits.slice(1)}`;
  if (digits.length === 9) return `+994${digits}`;
  if (digits.length > 0 && !digits.startsWith("9")) return `+994${digits}`;
  return digits ? `+${digits}` : "";
}

/**
 * A phone typed by staff: a whole Azerbaijani number (any spacing, or a leading 0), or an international one typed
 * with a leading `+` (8 to 15 digits, not `+994`).
 */
export function isValidTypedPhone(phone: string): boolean {
  const plain = phone.replace(/[\s()-]/g, "");
  if (plain.startsWith("+") && !plain.startsWith("+994")) return /^\+\d{8,15}$/.test(plain);
  return validateAzPhone(normalizeAzPhone(phone));
}
