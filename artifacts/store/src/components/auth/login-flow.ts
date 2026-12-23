import { apiFetch } from "@/lib/api-client";
import { createClient } from "@/lib/supabase/client";
import type { MessageKey } from "@/lib/i18n/messages/schema";

/**
 * Calls and answer mapping for the sign-in window (design note password-sign-in.md). Kept apart from the
 * component so LoginModal holds only the screens. Every error comes back as a message key, never a raw text.
 */

export type SignInResult =
  | { ok: true; isNew: boolean; accessToken: string; refreshToken: string }
  | { ok: false; key: MessageKey; minutes?: number; restart?: boolean };

const WEAK_KEYS: Record<string, MessageKey> = {
  too_short: "PasswordLogin.tooShort",
  too_long: "PasswordLogin.tooLong",
  too_common: "PasswordLogin.tooCommon",
  contains_phone: "PasswordLogin.containsPhone",
  too_simple: "PasswordLogin.tooSimple",
};

/** Canonical +994 form of what the user typed. */
export function formatPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.startsWith("994")) return `+${digits}`;
  if (digits.startsWith("0")) return `+994${digits.slice(1)}`;
  if (digits.length === 9) return `+994${digits}`;
  if (digits.length > 0 && !digits.startsWith("9")) return `+994${digits}`;
  return digits ? `+${digits}` : "";
}

export const isValidPhone = (phone: string): boolean => /^\+994\d{9}$/.test(phone);

async function post(path: string, body: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await apiFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.ok ? 200 : res.status, data };
}

function session(data: Record<string, unknown>): SignInResult {
  return {
    ok: true,
    isNew: data.isNew === true,
    accessToken: String(data.access_token ?? ""),
    refreshToken: String(data.refresh_token ?? ""),
  };
}

const minutesOf = (data: Record<string, unknown>): number => Math.max(1, Math.ceil(Number(data.retry_after ?? 60) / 60));

/** Phone and password sign-in. */
export async function passwordSignIn(phone: string, password: string): Promise<SignInResult> {
  const { status, data } = await post("/auth/password/login", { phone, password });
  if (status === 200) return session(data);
  if (data.error === "ip_blocked") return { ok: false, key: "PasswordLogin.ipBlocked" };
  if (status === 429 || data.retry_after !== undefined) return { ok: false, key: "PasswordLogin.tooManyAttempts", minutes: minutesOf(data) };
  if (status === 401) return { ok: false, key: "PasswordLogin.wrongCredentials" };
  if (status === 400) return { ok: false, key: "PasswordLogin.invalidPhone" };
  return { ok: false, key: "PasswordLogin.failed" };
}

export type RequestCodeResult =
  | { ok: true }
  | { ok: false; key: MessageKey; reason?: string; retryAfter?: number; shopPhone?: string };

/** Asks for a WhatsApp code with cooldown / daily-limit details (#615 Part C). */
export async function requestCodeDetailed(phone: string): Promise<RequestCodeResult> {
  const { status, data } = await post("/auth/otp/request", { phone });
  if (status === 200) return { ok: true };
  if (data.error === "ip_blocked") return { ok: false, key: "PasswordLogin.ipBlocked" };
  const reason = typeof data.reason === "string" ? data.reason : undefined;
  const retryAfter = typeof data.retry_after === "number" ? data.retry_after : undefined;
  const shopPhone = typeof data.shop_phone === "string" && data.shop_phone.trim() ? data.shop_phone.trim() : undefined;
  if (reason === "cooldown") return { ok: false, key: "PasswordLogin.cooldown", reason, retryAfter };
  if (reason && reason.startsWith("rate_limit")) return { ok: false, key: "PasswordLogin.rateLimit", reason, shopPhone };
  if (status === 429) return { ok: false, key: "PasswordLogin.rateLimit", reason, shopPhone };
  if (status === 400) return { ok: false, key: "PasswordLogin.invalidPhone" };
  return { ok: false, key: "PasswordLogin.failed" };
}

/** Asks for a WhatsApp code. Null when it was sent, otherwise the message to show. */
export async function requestCode(phone: string): Promise<MessageKey | null> {
  const result = await requestCodeDetailed(phone);
  return result.ok ? null : result.key;
}

/** Checks the code and, when given, sets the new password in the same step. */
export async function verifyCode(phone: string, code: string, newPassword?: string): Promise<SignInResult> {
  const body = newPassword ? { phone, code, new_password: newPassword } : { phone, code };
  const { status, data } = await post("/auth/otp/verify", body);
  if (status === 200) return session(data);
  if (data.error === "ip_blocked") return { ok: false, key: "PasswordLogin.ipBlocked" };
  if (data.error === "weak_password") return { ok: false, key: WEAK_KEYS[String(data.reason)] ?? "PasswordLogin.tooSimple" };
  if (data.error === "password_required") return { ok: false, key: "PasswordLogin.passwordRequired", restart: true };
  if (data.reason === "invalid_code") return { ok: false, key: "PasswordLogin.codeInvalid" };
  if (data.reason === "max_attempts") return { ok: false, key: "PasswordLogin.codeMaxAttempts", restart: true };
  if (data.reason === "not_found_or_expired") return { ok: false, key: "PasswordLogin.codeExpired", restart: true };
  return { ok: false, key: "PasswordLogin.failed" };
}

/** Stores the session in the browser and moves a guest cart into the account. */
export async function startSession(result: { accessToken: string; refreshToken: string }, cartSessionId: string | null): Promise<void> {
  if (!result.accessToken) return;
  await createClient().auth.setSession({ access_token: result.accessToken, refresh_token: result.refreshToken });
  if (cartSessionId) {
    apiFetch("/cart/merge", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${result.accessToken}` },
      body: JSON.stringify({ session_id: cartSessionId }),
    }).catch(() => {});
  }
}
