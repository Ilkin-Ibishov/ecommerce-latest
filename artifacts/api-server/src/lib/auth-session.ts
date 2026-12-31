import type { Logger } from "pino";
import { getAdminSupabase, getSupabase } from "./supabase";
import { PLATFORM_SCOPE } from "./service-scope";
import { isAuthServerError } from "./observability";

/**
 * Store account and session helpers shared by the code sign-in (/auth/otp/verify) and the password sign-in
 * (/auth/password/login). Moved out of routes/auth.ts unchanged so both routes make users and sessions the same way.
 */

// The store account half lives in auth-store-user.ts (#914); one import path for both routes and their tests.
export {
  accountKeys,
  findOrCreateStoreUser,
  findStoreUser,
  findStoreUserDetailed,
  type StoreUser,
} from "./auth-store-user";

export type SessionTokens = { access_token: string; refresh_token: string };

export type SessionIssueOutcome =
  | { ok: true; tokens: SessionTokens }
  | { ok: false; error: unknown };

function extractAuthErrorSummary(err: unknown): Record<string, unknown> {
  if (!err || typeof err !== "object") return { errorMessage: String(err) };
  const rec = err as { message?: unknown; status?: unknown; code?: unknown; name?: unknown };
  return {
    ...(typeof rec.name === "string" && rec.name ? { errorName: rec.name } : {}),
    ...(typeof rec.status === "number" ? { errorStatus: rec.status } : {}),
    ...(typeof rec.code === "string" && rec.code ? { errorCode: rec.code } : {}),
    ...(typeof rec.message === "string" && rec.message ? { errorMessage: rec.message } : {}),
  };
}

/**
 * Issues a session without any stored Auth password. Checks `getUserById` first so confirmed
 * accounts with the matching internal email skip `updateUserById` (preventing GoTrue write 500s),
 * while phone-only or legacy accounts without a matching confirmed email are updated before calling
 * `generateLink` (so GoTrue does not fail or create a separate ghost user).
 */
export async function issueSessionDetailed(
  log: Logger,
  userId: string,
  tempEmail: string,
): Promise<SessionIssueOutcome> {
  // Auth Admin calls only: no store table is read or written.
  const admin = getAdminSupabase(PLATFORM_SCOPE);
  const authAdmin = admin.auth.admin as typeof admin.auth.admin & {
    getUserById?: (id: string) => Promise<{
      data: { user: { email?: string | null; email_confirmed_at?: string | null } | null };
      error: unknown;
    }>;
  };

  let needsEmailSync = false;
  if (typeof authAdmin.getUserById === "function") {
    const userRes = await authAdmin.getUserById(userId);
    if (userRes.error) {
      if (isAuthServerError(userRes.error)) {
        log.error({ ...extractAuthErrorSummary(userRes.error), userId }, "[Auth Session] getUserById failed");
        return { ok: false, error: userRes.error };
      }
      needsEmailSync = true;
    } else {
      const authUser = userRes.data?.user;
      needsEmailSync = !authUser || authUser.email !== tempEmail || !authUser.email_confirmed_at;
    }
  }

  const syncEmail = async (initialError?: unknown): Promise<{ error?: unknown }> => {
    const { error: updateErr } = await admin.auth.admin.updateUserById(userId, { email: tempEmail, email_confirm: true });
    if (updateErr) {
      log.error(
        {
          ...extractAuthErrorSummary(updateErr),
          ...(initialError ? { initialError: extractAuthErrorSummary(initialError) } : {}),
          userId,
        },
        "[Auth Session] updateUser for session failed",
      );
      return { error: updateErr };
    }
    return {};
  };

  if (needsEmailSync) {
    const synced = await syncEmail();
    if (synced.error) return { ok: false, error: synced.error };
  }

  let linkRes = await admin.auth.admin.generateLink({ type: "magiclink", email: tempEmail });
  let tokenHash = linkRes.data?.properties?.hashed_token;

  if ((linkRes.error || !tokenHash) && !needsEmailSync) {
    const initialErr = linkRes.error ?? new Error("Session magiclink token missing");
    const rec = initialErr as { name?: unknown; status?: unknown };
    if (rec.name === "AuthRetryableFetchError" || rec.status === 429) {
      log.error({ ...extractAuthErrorSummary(initialErr), userId }, "[Auth Session] generateLink transient failure");
      return { ok: false, error: initialErr };
    }
    const synced = await syncEmail(linkRes.error);
    if (synced.error) return { ok: false, error: synced.error };

    linkRes = await admin.auth.admin.generateLink({ type: "magiclink", email: tempEmail });
    tokenHash = linkRes.data?.properties?.hashed_token;
  }

  if (linkRes.error || !tokenHash) {
    const err = linkRes.error ?? new Error("Session magiclink token missing");
    log.error({ ...extractAuthErrorSummary(err), userId }, "[Auth Session] generateLink failed");
    return { ok: false, error: err };
  }

  const { data: signInData, error: signInErr } = await getSupabase().auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
  if (signInErr || !signInData.session) {
    const err = signInErr ?? new Error("Session missing after verifyOtp");
    log.error({ ...extractAuthErrorSummary(err), userId }, "[Auth Session] verifyOtp failed");
    return { ok: false, error: err };
  }
  return { ok: true, tokens: { access_token: signInData.session.access_token, refresh_token: signInData.session.refresh_token } };
}

export async function issueSession(log: Logger, userId: string, tempEmail: string): Promise<SessionTokens | null> {
  const outcome = await issueSessionDetailed(log, userId, tempEmail);
  return outcome.ok ? outcome.tokens : null;
}
