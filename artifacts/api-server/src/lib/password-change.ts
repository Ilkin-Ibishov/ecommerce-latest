import type { Logger } from "pino";
import { hashPassword, verifyPassword } from "./password";
import {
  clearLoginThrottle,
  passwordHashFor,
  recordAuthEvent,
  revokeSessions,
  savePasswordHash,
} from "./auth-security";
import { sendWhatsAppPasswordChanged } from "./whatsapp";

/**
 * Sets or replaces a password after a correct WhatsApp code (design note password-sign-in.md §3).
 * - No password yet: saves it ("password_set").
 * - The same password again: nothing changes, it is a plain code sign-in ("otp_login").
 * - A different password: saves it, ends every session of the account on all devices, sends a WhatsApp notice
 *   and records "password_reset", so a reset the owner of the phone did not make is noticed.
 * The failed-attempt count is cleared in every case, since the code proves the phone.
 */
export async function applyNewPassword(
  log: Logger,
  input: { storeId: string; userId: string; phone: string; password: string; ip?: string | null },
): Promise<{ ok: boolean; changed: boolean }> {
  const { storeId, userId, phone, password, ip } = input;
  try {
    const current = await passwordHashFor(storeId, userId);
    if (current && (await verifyPassword(password, current))) {
      await clearLoginThrottle(log, storeId, phone);
      await recordAuthEvent(log, storeId, "otp_login", { userId, ip });
      return { ok: true, changed: false };
    }
    await savePasswordHash(storeId, userId, await hashPassword(password));
    await clearLoginThrottle(log, storeId, phone);
    if (!current) {
      await recordAuthEvent(log, storeId, "password_set", { userId, ip });
      return { ok: true, changed: true };
    }
    // Replacing a password: anyone holding an old session is signed out before the new session is issued.
    if (await revokeSessions(log, userId)) {
      await recordAuthEvent(log, storeId, "sessions_revoked", { userId, ip });
    }
    await recordAuthEvent(log, storeId, "password_reset", { userId, ip });
    const notice = await sendWhatsAppPasswordChanged(storeId, phone);
    if (!notice.ok) log.warn({ error: notice.error }, "password changed notice not sent");
    return { ok: true, changed: true };
  } catch (err) {
    log.error({ err }, "password save failed");
    return { ok: false, changed: false };
  }
}

/** Whether the user has a password; undefined when it cannot be read (the answer then leaves the field out). */
export async function readHasPassword(log: Logger, storeId: string, userId: string): Promise<boolean | undefined> {
  try {
    return (await passwordHashFor(storeId, userId)) !== null;
  } catch (err) {
    log.warn({ err }, "password lookup failed");
    return undefined;
  }
}
