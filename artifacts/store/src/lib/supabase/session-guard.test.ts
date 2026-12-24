import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { GUEST_MODE_FLAG_KEY, guardStoredSession, SESSION_READ_TIMEOUT_MS } from "./session-guard";

// Dec 23–24 (#647, #670): a signed-in phone sent no database request at all and the storefront stayed on its
// loading skeleton, even after its saved session was removed. A client that never finishes starting must not hang
// the page: after a few seconds the tab opens as a guest.

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
  };
}

const never = () => new Promise<never>(() => {});

describe("guardStoredSession", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("waits no longer than five seconds", () => {
    expect(SESSION_READ_TIMEOUT_MS).toBeLessThanOrEqual(5_000);
  });

  it("does nothing when the session loads in time", async () => {
    const reload = vi.fn();
    const result = guardStoredSession({ getSession: async () => ({ data: { session: null } }), flags: memoryStorage(), reload });
    await expect(result).resolves.toBe("ok");
    expect(reload).not.toHaveBeenCalled();
  });

  it("treats a failed read as loaded, since the client is not stuck", async () => {
    const reload = vi.fn();
    const result = guardStoredSession({ getSession: () => Promise.reject(new Error("network")), flags: memoryStorage(), reload });
    await expect(result).resolves.toBe("ok");
    expect(reload).not.toHaveBeenCalled();
  });

  it("opens the tab as a guest when the client is stuck, then stops", async () => {
    const flags = memoryStorage();
    const reload = vi.fn();
    const report = vi.fn();
    const first = guardStoredSession({ getSession: never, flags, reload, report });
    await vi.advanceTimersByTimeAsync(SESSION_READ_TIMEOUT_MS);
    await expect(first).resolves.toBe("guest");
    expect(flags.getItem(GUEST_MODE_FLAG_KEY)).not.toBeNull();
    expect(reload).toHaveBeenCalledTimes(1);

    const second = guardStoredSession({ getSession: never, flags, reload, report });
    await vi.advanceTimersByTimeAsync(SESSION_READ_TIMEOUT_MS);
    await expect(second).resolves.toBe("skipped");
    expect(reload).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledTimes(2);
  });

  it("does not reload when it has nowhere to remember guest mode", async () => {
    const reload = vi.fn();
    const result = guardStoredSession({ getSession: never, reload });
    await vi.advanceTimersByTimeAsync(SESSION_READ_TIMEOUT_MS);
    await expect(result).resolves.toBe("skipped");
    expect(reload).not.toHaveBeenCalled();
  });
});
