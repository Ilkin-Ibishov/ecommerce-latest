import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  clearStoredSession,
  GUEST_MODE_FLAG_KEY,
  guardStoredSession,
  isSessionCookieName,
  SESSION_READ_TIMEOUT_MS,
  SESSION_RESET_COOLDOWN_MS,
} from "./session-guard";

// Dec 23: a phone with a saved sign-in sent no database request at all and the storefront stayed on its loading
// skeleton. A stored session that never finishes loading must not hang the page for good.

const KEY = "sb-abcd1234-auth-token";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get length() { return data.size; },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
  };
}

function cookieJar(names: string[]) {
  const jar = new Set(names);
  return {
    jar,
    get cookie() { return [...jar].map((n) => `${n}=v`).join("; "); },
    set cookie(value: string) {
      const name = value.split("=")[0];
      if (/Max-Age=0/.test(value)) jar.delete(name);
      else jar.add(name);
    },
  };
}

const never = () => new Promise<never>(() => {});

describe("guardStoredSession", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("does nothing when the session loads in time", async () => {
    const reload = vi.fn();
    const result = guardStoredSession({ getSession: async () => ({ data: { session: null } }), authKey: KEY, reload, flags: memoryStorage() });
    await expect(result).resolves.toBe("ok");
    expect(reload).not.toHaveBeenCalled();
  });

  it("treats a failed read as loaded, since the client is not stuck", async () => {
    const reload = vi.fn();
    const result = guardStoredSession({ getSession: () => Promise.reject(new Error("network")), authKey: KEY, reload, flags: memoryStorage() });
    await expect(result).resolves.toBe("ok");
    expect(reload).not.toHaveBeenCalled();
  });

  it("removes the stuck store session, keeps other data, and reloads once", async () => {
    const doc = cookieJar([KEY, `${KEY}.0`, `${KEY}.1`, "sb-platform-auth-token", "satio_lang"]);
    const local = memoryStorage({ [`${KEY}-code-verifier`]: "x", "satio:cart": "[1]" });
    const flags = memoryStorage();
    const reload = vi.fn();
    const report = vi.fn();
    const result = guardStoredSession({ getSession: never, authKey: KEY, doc, local, flags, reload, report, now: () => 1_000 });
    await vi.advanceTimersByTimeAsync(SESSION_READ_TIMEOUT_MS);
    await expect(result).resolves.toBe("reset");
    expect([...doc.jar].sort()).toEqual(["satio_lang", "sb-platform-auth-token"]);
    expect([...local.data.keys()]).toEqual(["satio:cart"]);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledTimes(1);
  });

  it("opens the tab as a guest when it is stuck again right after a reset, then stops", async () => {
    const flags = memoryStorage();
    const reload = vi.fn();
    let clock = 1_000;
    const run = () => guardStoredSession({ getSession: never, authKey: KEY, flags, reload, now: () => clock });

    const first = run();
    await vi.advanceTimersByTimeAsync(SESSION_READ_TIMEOUT_MS);
    await expect(first).resolves.toBe("reset");

    clock += SESSION_RESET_COOLDOWN_MS - 1;
    const second = run();
    await vi.advanceTimersByTimeAsync(SESSION_READ_TIMEOUT_MS);
    await expect(second).resolves.toBe("guest");
    expect(flags.getItem(GUEST_MODE_FLAG_KEY)).not.toBeNull();

    const third = run();
    await vi.advanceTimersByTimeAsync(SESSION_READ_TIMEOUT_MS);
    await expect(third).resolves.toBe("skipped");
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("resets the session again, not guest mode, once the cool-down has passed", async () => {
    const flags = memoryStorage();
    const reload = vi.fn();
    let clock = 1_000;
    const first = guardStoredSession({ getSession: never, authKey: KEY, flags, reload, now: () => clock });
    await vi.advanceTimersByTimeAsync(SESSION_READ_TIMEOUT_MS);
    await expect(first).resolves.toBe("reset");

    clock += SESSION_RESET_COOLDOWN_MS + 1;
    const later = guardStoredSession({ getSession: never, authKey: KEY, flags, reload, now: () => clock });
    await vi.advanceTimersByTimeAsync(SESSION_READ_TIMEOUT_MS);
    await expect(later).resolves.toBe("reset");
    expect(flags.getItem(GUEST_MODE_FLAG_KEY)).toBeNull();
  });

  it("does not reload when it has nowhere to remember the reset", async () => {
    const reload = vi.fn();
    const doc = cookieJar([KEY]);
    const result = guardStoredSession({ getSession: never, authKey: KEY, doc, reload });
    await vi.advanceTimersByTimeAsync(SESSION_READ_TIMEOUT_MS);
    await expect(result).resolves.toBe("skipped");
    expect(reload).not.toHaveBeenCalled();
    expect(doc.jar.has(KEY)).toBe(true);
  });
});

describe("session key matching", () => {
  it("matches the session cookie and its chunks only", () => {
    expect(isSessionCookieName(KEY, KEY)).toBe(true);
    expect(isSessionCookieName(`${KEY}.3`, KEY)).toBe(true);
    expect(isSessionCookieName(`${KEY}.x`, KEY)).toBe(false);
    expect(isSessionCookieName("sb-platform-auth-token", KEY)).toBe(false);
  });

  it("clears nothing else from local storage", () => {
    const local = memoryStorage({ [KEY]: "s", "sb-platform-auth-token": "p" });
    clearStoredSession(KEY, undefined, local);
    expect([...local.data.keys()]).toEqual(["sb-platform-auth-token"]);
  });
});
