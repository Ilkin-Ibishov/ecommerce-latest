import type { Logger } from "pino";
import { getAdminSupabase } from "./supabase";
import { PLATFORM_SCOPE } from "./service-scope";
import { recordAuthEvent } from "./auth-security";
import { isBypassPhone } from "./otp";
import { config } from "./config";

/**
 * IP block for code abuse (Ilkin, 2026-12-14; design note password-sign-in.md, case 1). An IP that asks for more
 * than IP_DAILY_CODE_LIMIT codes in 24 hours, across all stores, is blocked until someone unblocks it
 * (auth_ip_blocks.unblocked_at; the admin page for it comes after v1). The counts live in the database, so
 * they hold across API instances. Both calls fail open: a database error is logged and never blocks a person.
 */
export const IP_DAILY_CODE_LIMIT = 20;

/**
 * The fixed test phones (outside production only) and the CI run that switches off the auth limits do not count,
 * so test runs from one address never block it.
 */
export function ipCodeGateApplies(phone: string): boolean {
  return !config.e2eDisableAuthRateLimit && !isBypassPhone(phone);
}

/** True while the IP has a block nobody lifted. */
export async function isIpBlocked(log: Logger, ip: string | undefined): Promise<boolean> {
  if (!ip) return false;
  try {
    const { data, error } = await getAdminSupabase(PLATFORM_SCOPE).rpc("auth_ip_blocked", { p_ip: ip });
    if (error) throw error;
    return data === true;
  } catch (err) {
    log.error({ err }, "ip_block: check failed");
    return false;
  }
}

/**
 * Counts one code request for the IP in the given store. Returns false when the IP is (or has just become)
 * blocked; a new block is written to the store's sign-in audit log.
 */
export async function passIpCodeGate(log: Logger, storeId: string, ip: string | undefined): Promise<boolean> {
  if (!ip) return true;
  try {
    const { data, error } = await getAdminSupabase(storeId).rpc("otp_ip_gate", {
      p_store_id: storeId,
      p_ip: ip,
      p_max: IP_DAILY_CODE_LIMIT,
    });
    if (error) throw error;
    const result = typeof data === "object" && data !== null && !Array.isArray(data) ? data : {};
    if (result.blocked === true) {
      log.warn({ event: "ip_blocked", store_id: storeId }, "ip_blocked");
      await recordAuthEvent(log, storeId, "ip_blocked", { ip });
    }
    return result.allowed === true;
  } catch (err) {
    log.error({ err }, "ip_block: gate failed");
    return true;
  }
}
