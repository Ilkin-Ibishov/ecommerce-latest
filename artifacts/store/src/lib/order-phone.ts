import { formatPhone, isValidPhone } from "@/components/auth/login-flow";

/**
 * A phone typed on an admin order form: a whole Azerbaijani number once spacing and a leading 0 are cleaned up, or an
 * international one typed with a leading + (8 to 15 digits, not +994). Same rule as the server's isValidTypedPhone.
 */
export function isOrderPhoneOk(typed: string): boolean {
  const plain = typed.replace(/[\s()-]/g, "");
  if (plain.startsWith("+") && !plain.startsWith("+994")) return /^\+\d{8,15}$/.test(plain);
  return isValidPhone(formatPhone(typed.trim()));
}
