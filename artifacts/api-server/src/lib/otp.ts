import { createHash, randomInt } from "crypto";
import type { Json } from "@workspace/supabase-types";
import { getAdminSupabase } from "./supabase";
import { isProductionRuntime } from "./runtime-env";
import { config } from "./config";

/** RPC results typed as Json: narrow to an object so fields can be read safely. */
function asJsonObject(value: Json | null | undefined): { [key: string]: Json | undefined } {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
}

// A code is valid 5 minutes and used once (Ilkin, 2026-12-14).
const OTP_TTL_MINUTES = 5;
const COOLDOWN_SECONDS = 60;
const MAX_REQUESTS_PER_HOUR = 5;
const MAX_REQUESTS_PER_DAY = 5;
const MAX_VERIFY_ATTEMPTS = 5;

const IS_DEV = !isProductionRuntime();

// Test bypass: these phones accept TEST_CODE and skip rate limits — outside
// production only. In production the set is empty, so the bypass cannot match.
const TEST_PHONES = new Set<string>(
  IS_DEV ? ["+994550000001", "+994550000002", "+994550000003"] : [],
);
const TEST_CODE = "999999";

// Local login shortcut: phones listed in DEV_LOGIN_PHONES (comma separated, e.g. the owner's own
// admin number in artifacts/api-server/.env) also accept TEST_CODE. Kept apart from TEST_PHONES so
// the staff-assignment guards (isBypassPhone) do not treat a real admin as a test account.
// Empty outside development, so it cannot match in production.
if (!IS_DEV && config.devLoginPhones.trim()) {
  // A hard-coded code must never be an auth bypass in production: refuse to boot instead.
  throw new Error("DEV_LOGIN_PHONES must not be set in production (NODE_ENV=production or a Railway/Vercel host)");
}
const DEV_LOGIN_PHONES = new Set<string>(
  IS_DEV
    ? config.devLoginPhones.split(",").map((p) => p.trim()).filter(Boolean).map(normalizePhone)
    : [],
);

// In-memory OTP store used in dev/test mode so tests don't need the
// otp_requests DB table (which requires a Supabase SQL Editor migration).
// Format: `${storeId}:${phone}` -> { code (plaintext, for test retrieval), codeHash, expiresAt, attempts }
const devOtpStore = new Map<string, { code: string; codeHash: string; expiresAt: number; attempts: number }>();
const devKey = (storeId: string, phone: string) => `${storeId}:${phone}`;
const scopedPhone = (phone: string, namespace?: string) => (namespace ? `${namespace}:${phone}` : phone);
const devSendHistory = new Map<string, number[]>();

export function _resetDevOtpStore(): void {
  devOtpStore.clear();
  devSendHistory.clear();
}

export function validateAzPhone(phone: string): boolean {
  return /^\+994\d{9}$/.test(phone);
}

/**
 * A phone typed by staff: a whole Azerbaijani number (any spacing, or a leading 0), or an international one typed
 * with a leading + (8 to 15 digits, not +994). A foreign number is never passed through normalizePhone.
 */
export function isValidTypedPhone(phone: string): boolean {
  const plain = phone.replace(/[\s()-]/g, "");
  if (plain.startsWith("+") && !plain.startsWith("+994")) return /^\+\d{8,15}$/.test(plain);
  return validateAzPhone(normalizePhone(phone));
}

// Azerbaijani mobile prefixes (Azercell 10, 50, 51; Bakcell 55, 99; Nar 70, 77; Naxtel 60). Codes go only to
// these, so nobody can pump codes to landlines or made-up numbers (design note password-sign-in.md, case 1).
const AZ_MOBILE_PREFIXES = new Set(["10", "50", "51", "55", "60", "70", "77", "99"]);

/** True for a canonical +994 number on an Azerbaijani mobile prefix. */
export function isAzMobile(phone: string): boolean {
  return validateAzPhone(phone) && AZ_MOBILE_PREFIXES.has(phone.slice(4, 6));
}

export function isBypassPhone(phone: string): boolean {
  return TEST_PHONES.has(normalizePhone(phone));
}

/**
 * Normalize a phone number to the canonical Azerbaijan form `+994XXXXXXXXX`
 * (consistent with `validateAzPhone`). Pure and idempotent: applying it twice
 * yields the same result. Strips any non-digit characters, an optional `994`
 * country prefix, and a single leading `0` (national trunk prefix) before
 * re-applying the canonical `+994` prefix.
 *
 * Used to keep the `public.users` lookup, the Auth `createUser`/`upsert` writes,
 * and the `listUsers` recovery match all comparing the same canonical value, so
 * a stored-vs-queried format difference (e.g. `994...` vs `+994...`) can no
 * longer cause a false `existingRow = null`.
 */
export function normalizePhone(phone: string): string {
  let digits = (phone ?? "").replace(/\D/g, "");
  if (digits.startsWith("994")) digits = digits.slice(3);
  if (digits.startsWith("0")) digits = digits.slice(1);
  return `+994${digits}`;
}

function hashCode(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

// Dev-only: inject a known OTP code for a phone number (used by test suite)
export function devInjectOTP(storeId: string, phone: string, code: string, namespace?: string): void {
  devOtpStore.set(devKey(storeId, scopedPhone(phone, namespace)), {
    code,
    codeHash: hashCode(code),
    expiresAt: Date.now() + OTP_TTL_MINUTES * 60 * 1000,
    attempts: 0,
  });
}

// Dev-only: retrieve the last generated OTP code for a phone number (plaintext)
export function devGetLastOTP(storeId: string, phone: string, namespace?: string): string | null {
  const entry = devOtpStore.get(devKey(storeId, scopedPhone(phone, namespace)));
  if (!entry || Date.now() > entry.expiresAt) return null;
  return entry.code;
}

/** Seconds until this number may get a new code, read from its latest send (otp_send_log, as request_otp_code counts); the full cooldown when unknown. */
async function cooldownLeft(storeId: string, dbPhone: string): Promise<number> {
  const { data } = await getAdminSupabase()
    .from("otp_send_log")
    .select("created_at")
    .eq("store_id", storeId)
    .eq("phone", dbPhone)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data?.created_at) return COOLDOWN_SECONDS;
  const left = Math.ceil((new Date(data.created_at).getTime() + COOLDOWN_SECONDS * 1000 - Date.now()) / 1000);
  return Math.min(COOLDOWN_SECONDS, Math.max(1, left));
}

export async function requestOTP(
  storeId: string,
  phone: string,
  namespace?: string,
): Promise<{ allowed: boolean; reason?: string; code?: string; retryAfterSeconds?: number }> {
  const dbPhone = scopedPhone(phone, namespace);
  if (IS_DEV) {
    const now = Date.now();
    const key = devKey(storeId, dbPhone);
    if (!TEST_PHONES.has(phone)) {
      const oneHourAgo = now - 60 * 60 * 1000;
      const recent = (devSendHistory.get(key) ?? []).filter((ts) => ts >= now - 24 * 60 * 60 * 1000);
      devSendHistory.set(key, recent);
      if (recent.length > 0 && now - recent[recent.length - 1] < COOLDOWN_SECONDS * 1000) {
        const retryAfterSeconds = Math.max(1, Math.ceil((COOLDOWN_SECONDS * 1000 - (now - recent[recent.length - 1])) / 1000));
        return { allowed: false, reason: "cooldown", retryAfterSeconds };
      }
      if (recent.filter((ts) => ts >= oneHourAgo).length >= MAX_REQUESTS_PER_HOUR) {
        return { allowed: false, reason: "rate_limit_hour" };
      }
      if (recent.length >= MAX_REQUESTS_PER_DAY) {
        return { allowed: false, reason: "rate_limit_day" };
      }
      recent.push(now);
      devSendHistory.set(key, recent);
    }
    const code = String(randomInt(100000, 999999));
    devOtpStore.set(key, {
      code,
      codeHash: hashCode(code),
      expiresAt: now + OTP_TTL_MINUTES * 60 * 1000,
      attempts: 0,
    });
    console.log(`[DEV OTP] Store: ${storeId} Phone: ${dbPhone} → Code: ${code}`);
    return { allowed: true, code };
  }

  const code = String(randomInt(100000, 999999));
  const admin = getAdminSupabase();
  const { data, error } = await admin.rpc("request_otp_code", {
    p_store_id: storeId,
    p_phone: dbPhone,
    p_code_hash: hashCode(code),
    p_ttl_minutes: OTP_TTL_MINUTES,
    p_cooldown_seconds: COOLDOWN_SECONDS,
    p_max_per_hour: MAX_REQUESTS_PER_HOUR,
    p_max_per_day: MAX_REQUESTS_PER_DAY,
    p_store_max_per_day: config.otpStoreDailyCap,
  });
  if (error) {
    throw new Error(error.message || "Failed to request OTP");
  }
  const result = asJsonObject(data);
  if (!result.allowed) {
    const reason = typeof result.reason === "string" ? result.reason : "cooldown";
    return {
      allowed: false,
      reason,
      ...(reason === "cooldown" ? { retryAfterSeconds: await cooldownLeft(storeId, dbPhone) } : {}),
    };
  }
  return { allowed: true, code };
}

export async function checkRateLimit(storeId: string, phone: string): Promise<{ allowed: boolean; reason?: string }> {
  if (TEST_PHONES.has(phone) || IS_DEV) return { allowed: true };

  const admin = getAdminSupabase();
  const now = new Date();
  const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
  const oneMinuteAgo = new Date(now.getTime() - COOLDOWN_SECONDS * 1000);

  const { data: recent } = await admin
    .from("otp_requests")
    .select("created_at")
    .eq("store_id", storeId)
    .eq("phone", phone)
    .gte("created_at", oneHourAgo.toISOString())
    .order("created_at", { ascending: false });

  if (!recent) return { allowed: true };
  if (recent.length >= MAX_REQUESTS_PER_HOUR) return { allowed: false, reason: "rate_limit_hour" };
  if (recent.length > 0 && new Date(recent[0].created_at) > oneMinuteAgo) {
    return { allowed: false, reason: "cooldown" };
  }
  return { allowed: true };
}

export async function createOTP(storeId: string, phone: string): Promise<string> {
  if (IS_DEV) {
    const code = String(randomInt(100000, 999999));
    devOtpStore.set(devKey(storeId, phone), {
      code,
      codeHash: hashCode(code),
      expiresAt: Date.now() + OTP_TTL_MINUTES * 60 * 1000,
      attempts: 0,
    });
    console.log(`[DEV OTP] Store: ${storeId} Phone: ${phone} → Code: ${code}`);
    return code;
  }

  const code = String(randomInt(100000, 999999));
  const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000).toISOString();

  const admin = getAdminSupabase();
  await admin.from("otp_requests").insert({
    store_id: storeId,
    phone,
    code_hash: hashCode(code),
    expires_at: expiresAt,
    attempts: 0,
  });
  return code;
}

export async function verifyOTP(storeId: string, phone: string, code: string, namespace?: string): Promise<{ valid: boolean; reason?: string }> {
  // ─── TEST BYPASS: hardcoded code 999999 for designated test phones ───────
  // Remove after E2E testing is complete
  if ((TEST_PHONES.has(phone) || DEV_LOGIN_PHONES.has(normalizePhone(phone))) && code === TEST_CODE) {
    return { valid: true };
  }
  // ─── END TEST BYPASS ─────────────────────────────────────────────────────

  const dbPhone = scopedPhone(phone, namespace);

  // Dev mode: check in-memory store first
  if (IS_DEV) {
    const key = devKey(storeId, dbPhone);
    const entry = devOtpStore.get(key);
    if (!entry) return { valid: false, reason: "not_found_or_expired" };
    if (Date.now() > entry.expiresAt) {
      devOtpStore.delete(key);
      return { valid: false, reason: "not_found_or_expired" };
    }
    if (entry.attempts >= MAX_VERIFY_ATTEMPTS) {
      entry.codeHash = "";
      return { valid: false, reason: "max_attempts" };
    }
    entry.attempts += 1;
    if (entry.codeHash === "" || hashCode(code) !== entry.codeHash) {
      if (entry.attempts >= MAX_VERIFY_ATTEMPTS) {
        entry.codeHash = "";
      }
      return { valid: false, reason: "invalid_code" };
    }
    devOtpStore.delete(key);
    return { valid: true };
  }

  const admin = getAdminSupabase();
  const rpcFn = (admin as unknown as { rpc?: unknown }).rpc;
  if (typeof rpcFn === "function") {
    const { data, error } = await admin.rpc("consume_otp_attempt", {
      p_store_id: storeId,
      p_phone: dbPhone,
      p_code_hash: hashCode(code),
    });
    if (error) {
      throw new Error(error.message || "Failed to verify OTP");
    }
    const result = asJsonObject(data);
    return {
      valid: Boolean(result.valid),
      ...(typeof result.reason === "string" ? { reason: result.reason } : {}),
    };
  }

  const now = new Date().toISOString();
  const { data: otpRows } = await admin
    .from("otp_requests")
    .select("id, code_hash, expires_at, attempts")
    .eq("store_id", storeId)
    .eq("phone", dbPhone)
    .gt("expires_at", now)
    .order("created_at", { ascending: false })
    .limit(1);

  if (!otpRows || otpRows.length === 0) return { valid: false, reason: "not_found_or_expired" };
  return { valid: false, reason: "not_found_or_expired" };
}
