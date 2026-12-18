import { formatPhone, isValidPhone } from "@/components/auth/login-flow";

/** A phone typed on an admin order form: a whole Azerbaijani number once spacing and a leading 0 are cleaned up. */
export const isOrderPhoneOk = (typed: string): boolean => isValidPhone(formatPhone(typed.trim()));
