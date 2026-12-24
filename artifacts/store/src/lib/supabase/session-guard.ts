/**
 * Guard against a Supabase client that never finishes starting.
 *
 * Every Supabase query waits for the client to read the stored session first. On Dec 23–24 a signed-in Android
 * phone never got past that step (#647, #670): the API answered, yet the page sent no database request and the
 * home page stayed on its loading skeleton, even after the saved session was removed. The guard times the read.
 * When it is stuck, it turns on guest mode for this tab and reloads once: in guest mode the client keeps no
 * session and takes no lock, so the page opens as a guest whatever the cause. The saved session stays for the next
 * tab. Stuck even in guest mode, nothing more is done, so the page never loops. Each step is reported.
 */

/**
 * How long the stored session may take to read before the tab falls back to guest mode. A shopper should not wait
 * longer; a token refresh slower than this on a weak connection only costs that tab its sign-in.
 */
export const SESSION_READ_TIMEOUT_MS = 5_000;
/** Session-storage key that makes this tab's Supabase client a guest client (read by lib/supabase/client.ts). */
export const GUEST_MODE_FLAG_KEY = "satio:auth-guest";

export type SessionGuardResult = "ok" | "guest" | "skipped";

export interface SessionGuardDeps {
  /** Reads the stored session; the guard only waits on it. */
  getSession: () => Promise<unknown>;
  /** This tab's session storage, where guest mode is remembered across the reload. */
  flags?: Pick<Storage, "getItem" | "setItem">;
  reload?: () => void;
  report?: (error: Error) => void;
  timeoutMs?: number;
}

/**
 * Waits up to `timeoutMs` for the stored session. "ok": it settled (with or without a session, or with an error).
 * "guest": it was stuck, so the tab reloads in guest mode. "skipped": stuck in guest mode too, or there is no
 * session storage to remember guest mode in, so nothing more is done.
 */
export async function guardStoredSession(deps: SessionGuardDeps): Promise<SessionGuardResult> {
  const timeoutMs = deps.timeoutMs ?? SESSION_READ_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stuck = await Promise.race([
    deps.getSession().then(() => false, () => false),
    new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(true), timeoutMs); }),
  ]);
  clearTimeout(timer);
  if (!stuck) return "ok";

  try {
    if (!deps.flags) {
      deps.report?.(new Error("Supabase client stuck; no session storage for guest mode"));
      return "skipped";
    }
    if (deps.flags.getItem(GUEST_MODE_FLAG_KEY) !== null) {
      deps.report?.(new Error("Supabase client still stuck in guest mode"));
      return "skipped";
    }
    // The flag is written before the reload, so a storage that refuses it starts no reload.
    deps.flags.setItem(GUEST_MODE_FLAG_KEY, "1");
  } catch {
    return "skipped";
  }
  deps.report?.(new Error(`Supabase client not ready after ${timeoutMs} ms; opening this tab as a guest`));
  deps.reload?.();
  return "guest";
}
