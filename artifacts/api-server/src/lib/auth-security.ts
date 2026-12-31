import type { Logger } from "pino";
import { getAdminSupabase } from "./supabase";
import { PLATFORM_SCOPE } from "./service-scope";

/**
 * Password storage, the per-phone sign-in throttle, session revocation and the sign-in audit log
 * (design note password-sign-in.md §4). Every table here is service-role only; clients never read it.
 * The audit write never fails a sign-in: a lost audit row is logged, not shown to the user.
 */

export type AuthEvent =
  | "password_login_ok"
  | "password_login_failed"
  | "password_login_throttled"
  | "password_set"
  | "password_reset"
  | "otp_login"
  | "staff_password_reset"
  | "sessions_revoked"
  | "ip_blocked";

const db = (storeId: string) => getAdminSupabase(storeId) as any;

/** The stored hash for a user of this store, or null when the user has no password yet. Throws on a read error. */
export async function passwordHashFor(storeId: string, userId: string): Promise<string | null> {
  const { data, error } = await db(storeId)
    .from("user_passwords").select("password_hash").eq("store_id", storeId).eq("user_id", userId).maybeSingle();
  if (error) throw new Error(`user_passwords read failed: ${error.message}`);
  return data?.password_hash ?? null;
}

/** Saves (or replaces) the user's password hash. Throws on a write error. */
export async function savePasswordHash(storeId: string, userId: string, hash: string): Promise<void> {
  const { error } = await db(storeId).from("user_passwords").upsert(
    { user_id: userId, store_id: storeId, password_hash: hash, updated_at: new Date().toISOString() },
    { onConflict: "user_id" },
  );
  if (error) throw new Error(`user_passwords write failed: ${error.message}`);
}

/** Removes the user's password, so the next sign-in has to set a new one with a WhatsApp code. */
export async function deletePassword(storeId: string, userId: string): Promise<void> {
  const { error } = await db(storeId).from("user_passwords").delete().eq("store_id", storeId).eq("user_id", userId);
  if (error) throw new Error(`user_passwords delete failed: ${error.message}`);
}

/** When the phone may try a password again in this store, or null when it is not blocked. Throws on error. */
export async function loginBlockedUntil(storeId: string, phone: string): Promise<Date | null> {
  const { data, error } = await db(storeId).rpc("password_login_blocked_until", { p_store_id: storeId, p_phone: phone });
  if (error) throw new Error(`password_login_blocked_until failed: ${error.message}`);
  return typeof data === "string" ? new Date(data) : null;
}

/** Records a password attempt. A success clears the count; a failure may start a wait. Returns the wait's end. */
export async function recordLoginResult(storeId: string, phone: string, ok: boolean): Promise<Date | null> {
  const { data, error } = await db(storeId).rpc("password_login_record", { p_store_id: storeId, p_phone: phone, p_ok: ok });
  if (error) throw new Error(`password_login_record failed: ${error.message}`);
  return typeof data === "string" ? new Date(data) : null;
}

/** Clears the phone's failed-attempt count (after a reset by WhatsApp code). Never throws. */
export async function clearLoginThrottle(log: Logger, storeId: string, phone: string): Promise<void> {
  try {
    await recordLoginResult(storeId, phone, true);
  } catch (err) {
    log.warn({ err }, "password throttle clear failed");
  }
}

/** Ends every session of the user (all devices). Returns false when it could not; the caller decides. */
export async function revokeSessions(log: Logger, userId: string): Promise<boolean> {
  try {
    const { error } = await (getAdminSupabase(PLATFORM_SCOPE) as any).rpc("revoke_user_sessions", { p_user_id: userId });
    if (error) {
      log.error({ err: error }, "revoke_user_sessions failed");
      return false;
    }
    return true;
  } catch (err) {
    log.error({ err }, "revoke_user_sessions threw");
    return false;
  }
}

/** Writes one sign-in audit row. Never throws and never fails the request. */
export async function recordAuthEvent(
  log: Logger,
  storeId: string,
  event: AuthEvent,
  details: { userId?: string | null; actorId?: string | null; ip?: string | null } = {},
): Promise<void> {
  try {
    const { error } = await db(storeId).from("auth_events").insert({
      store_id: storeId,
      event,
      user_id: details.userId ?? null,
      actor_id: details.actorId ?? null,
      ip: details.ip ?? null,
    });
    if (error) log.warn({ err: error, event }, "auth_events insert failed");
  } catch (err) {
    log.warn({ err, event }, "auth_events insert threw");
  }
}

/** #536 (rbac-v1 §6.5): which of these users of the store have set a password. Throws on a read error. */
export async function usersWithPassword(storeId: string, userIds: readonly string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const { data, error } = await db(storeId)
    .from("user_passwords").select("user_id").eq("store_id", storeId).in("user_id", [...userIds]);
  if (error) throw new Error(`user_passwords read failed: ${error.message}`);
  return new Set(((data ?? []) as Array<{ user_id: string }>).map((r) => r.user_id));
}

/** The events that count as a sign-in for the team list's "last sign-in" (S37). */
export const SIGN_IN_EVENTS: readonly AuthEvent[] = ["otp_login", "password_login_ok", "password_set"];

/** #536 (S37): the user's newest sign-in in this store, or null. One index scan (auth_events_user_recent_idx). */
export async function lastSignInAt(storeId: string, userId: string): Promise<string | null> {
  const { data, error } = await db(storeId)
    .from("auth_events").select("created_at")
    .eq("store_id", storeId).eq("user_id", userId).in("event", [...SIGN_IN_EVENTS])
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(`auth_events read failed: ${error.message}`);
  return (data?.created_at as string | undefined) ?? null;
}
