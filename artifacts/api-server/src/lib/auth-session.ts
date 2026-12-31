import type { Logger } from "pino";
import { getAdminSupabase, getSupabase } from "./supabase";
import { PLATFORM_SCOPE } from "./service-scope";
import { normalizePhone } from "./otp";
import { phoneAuthEmail } from "./phone-auth";
import { isAuthServerError } from "./observability";

/**
 * Store account and session helpers shared by the code sign-in (/auth/otp/verify) and the password sign-in
 * (/auth/password/login). Moved out of routes/auth.ts unchanged so both routes make users and sessions the same way.
 */

export type StoreUser = { userId: string; isNew: boolean; phone: string; email: string };
export type SessionTokens = { access_token: string; refresh_token: string };

/** Canonical phone and the internal Auth address for a phone in a store. */
export function accountKeys(storeId: string, phone: string): { phone: string; email: string } {
  // Canonical phone used consistently for the public.users lookup, the Auth createUser/upsert writes and the
  // recovery match, so a stored-vs-queried format difference cannot cause a false miss.
  const normalizedPhone = normalizePhone(phone);
  // Auth users carry no phone (it is unique per project, so one number could not exist in two stores).
  // Their internal address includes the store id instead.
  return { phone: normalizedPhone, email: phoneAuthEmail(normalizedPhone.replace(/^\+/, ""), storeId) };
}

/** Looks up the store's user for this phone, surfacing DB errors instead of masking them as missing user. */
export async function findStoreUserDetailed(
  storeId: string,
  phone: string,
): Promise<{ user: { id: string; role: string } | null; error?: unknown }> {
  const { data, error } = await (getAdminSupabase(storeId) as any)
    .from("users")
    .select("id, role")
    .eq("store_id", storeId)
    .eq("phone", normalizePhone(phone))
    .maybeSingle();
  if (error) return { user: null, error };
  return { user: data ? { id: data.id, role: data.role } : null };
}

/** The store's user for this phone, or null. Never creates one. */
export async function findStoreUser(storeId: string, phone: string): Promise<{ id: string; role: string } | null> {
  const res = await findStoreUserDetailed(storeId, phone);
  return res.user;
}

/** Finds the store's user for this phone or creates one (Auth user plus public.users row). Null on failure. */
export async function findOrCreateStoreUser(log: Logger, storeId: string, phone: string): Promise<StoreUser | null> {
  const admin = getAdminSupabase(storeId);
  const keys = accountKeys(storeId, phone);
  const tempEmail = keys.email;

  const { data: existingRow } = await (admin as any)
    .from("users")
    .select("id")
    .eq("store_id", storeId)
    .eq("phone", keys.phone)
    .maybeSingle();
  if (existingRow) return { userId: existingRow.id, isNew: false, ...keys };

  let userId: string;
  let isNew = false;
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email: tempEmail,
    email_confirm: true,
    // Only the server writes app_metadata; handle_new_user reads the store here.
    app_metadata: { store_id: storeId },
  });

  if (createErr) {
    // User might already exist in auth but not in public.users (or stored under legacy phone).
    let foundUserId: string | null = null;
    const rpcFn = (admin as unknown as { rpc?: unknown }).rpc;
    if (typeof rpcFn === "function") {
      const { data: rpcId, error: rpcErr } = await (admin as any).rpc("find_auth_user_id_by_email", { p_email: tempEmail });
      if (!rpcErr) {
        if (typeof rpcId === "string" && rpcId) {
          foundUserId = rpcId;
        } else {
          log.error({ err: createErr }, "[OTP Verify] could not create or find auth user");
          return null;
        }
      } else {
        log.warn({ err: rpcErr }, "[OTP Verify] find_auth_user_id_by_email failed, falling back to listUsers");
      }
    }

    if (!foundUserId) {
      for (let page = 1; page <= 100; page++) {
        const { data: listData, error: listErr } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (listErr || !listData?.users) {
          log.error({ err: listErr }, "[OTP Verify] listUsers recovery failed");
          return null;
        }
        // Same rule as find_auth_user_id_by_email (S16 review A2): only a user the server created for this
        // store (app_metadata names it) is adopted, never one made through the public sign-up API.
        const match = listData.users.find(
          (u) => u.email === tempEmail && (u.app_metadata as { store_id?: unknown } | undefined)?.store_id === storeId,
        );
        if (match) {
          foundUserId = match.id;
          break;
        }
        if (listData.users.length < 1000) break;
      }
    }

    if (!foundUserId) {
      log.error({ err: createErr }, "[OTP Verify] could not create or find auth user");
      return null;
    }
    userId = foundUserId;
  } else {
    userId = created.user.id;
    isNew = true;
  }

  // Ensure public.users row exists. No `role` here: a new row gets the column default ('customer'), and an
  // existing row stored under a legacy phone format (which the lookup above misses) must keep its staff role.
  const { error: upsertErr } = await (admin as any).from("users").upsert({
    id: userId,
    store_id: storeId,
    phone: keys.phone,
    email: null, // the internal Auth address is not a contact address
  }, { onConflict: "id" });
  if (upsertErr) {
    log.error({ err: upsertErr }, "[OTP Verify] users upsert failed");
    return null;
  }
  return { userId, isNew, ...keys };
}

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
