/**
 * Guard against a stored sign-in that never finishes loading.
 *
 * Every Supabase query waits for the client to read the stored session first. When that read never settles
 * (seen on an Android phone on Dec 23: the API answered, yet the page sent no database request for minutes and
 * the home page stayed on its loading skeleton), the whole storefront or admin hangs. The guard times the read.
 * First stuck read: it removes this store's saved session and reloads once. Stuck again within the cool-down
 * (the cause was not the session, #670): it turns on guest mode for this tab, in which the client keeps no session
 * and takes no lock, and reloads once more, so the page opens as a guest. Stuck even then: nothing more is done, so
 * the page never loops. Each step is reported.
 */

/**
 * How long the stored session may take to read before it counts as stuck. The read may refresh an expired
 * token over the network, so this leaves room for a slow mobile connection before anyone is signed out.
 */
export const SESSION_READ_TIMEOUT_MS = 10_000;
/** A reset within this window starts no second reload. */
export const SESSION_RESET_COOLDOWN_MS = 60_000;
const RESET_FLAG_KEY = "satio:auth-session-reset";
/** Session-storage key that makes this tab's Supabase client a guest client (read by lib/supabase/client.ts). */
export const GUEST_MODE_FLAG_KEY = "satio:auth-guest";

export type SessionGuardResult = "ok" | "reset" | "guest" | "skipped";

export interface SessionGuardDeps {
  /** Reads the stored session; the guard only waits on it. */
  getSession: () => Promise<unknown>;
  /** Storage key of the store session (sb-<ref>-auth-token); cookies and local storage under it are removed. */
  authKey: string;
  doc?: Pick<Document, "cookie">;
  local?: Pick<Storage, "length" | "key" | "removeItem">;
  flags?: Pick<Storage, "getItem" | "setItem">;
  reload?: () => void;
  report?: (error: Error) => void;
  now?: () => number;
  timeoutMs?: number;
}

/** True for the session cookie itself and its chunks (`<key>.0`, `<key>.1`, ...). */
export function isSessionCookieName(name: string, authKey: string): boolean {
  if (name === authKey) return true;
  const prefix = `${authKey}.`;
  return name.startsWith(prefix) && /^\d+$/.test(name.slice(prefix.length));
}

/** Removes the store session from cookies and local storage. Other keys, the platform session included, stay. */
export function clearStoredSession(authKey: string, doc?: Pick<Document, "cookie">, local?: SessionGuardDeps["local"]): void {
  if (doc) {
    for (const part of doc.cookie.split(";")) {
      const name = part.split("=")[0]?.trim();
      if (name && isSessionCookieName(name, authKey)) {
        doc.cookie = `${name}=; Max-Age=0; path=/; SameSite=Lax`;
      }
    }
  }
  if (local) {
    const keys: string[] = [];
    for (let i = 0; i < local.length; i++) {
      const key = local.key(i);
      if (key && (key === authKey || key.startsWith(`${authKey}-`) || isSessionCookieName(key, authKey))) keys.push(key);
    }
    for (const key of keys) local.removeItem(key);
  }
}

/**
 * Waits up to `timeoutMs` for the stored session. "ok": it settled (with or without a session, or with an
 * error). "reset": it was stuck, the session was removed and the page reloads. "guest": stuck again right after a
 * reset, so the tab reloads in guest mode. "skipped": stuck in guest mode too, or no session storage, so nothing
 * more is done.
 */
export async function guardStoredSession(deps: SessionGuardDeps): Promise<SessionGuardResult> {
  const timeoutMs = deps.timeoutMs ?? SESSION_READ_TIMEOUT_MS;
  const now = deps.now ?? Date.now;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stuck = await Promise.race([
    deps.getSession().then(() => false, () => false),
    new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(true), timeoutMs); }),
  ]);
  clearTimeout(timer);
  if (!stuck) return "ok";
  // Without a place for the flag a reload could repeat, so nothing is removed or reloaded.
  if (!deps.flags) {
    deps.report?.(new Error("Stored session stuck; no session storage for a guarded reset"));
    return "skipped";
  }

  try {
    const last = Number(deps.flags.getItem(RESET_FLAG_KEY) ?? 0);
    if (last && now() - last < SESSION_RESET_COOLDOWN_MS) {
      if (deps.flags.getItem(GUEST_MODE_FLAG_KEY) !== null) {
        deps.report?.(new Error("Supabase client still stuck in guest mode"));
        return "skipped";
      }
      deps.flags.setItem(GUEST_MODE_FLAG_KEY, String(now()));
      deps.report?.(new Error("Stored session still stuck after a reset; opening this tab as a guest"));
      deps.reload?.();
      return "guest";
    }
    // The flag is written before anything is removed, so a storage that refuses it starts no reload.
    deps.flags.setItem(RESET_FLAG_KEY, String(now()));
  } catch {
    return "skipped";
  }
  clearStoredSession(deps.authKey, deps.doc, deps.local);
  deps.report?.(new Error(`Stored session read took over ${timeoutMs} ms; session removed`));
  deps.reload?.();
  return "reset";
}
