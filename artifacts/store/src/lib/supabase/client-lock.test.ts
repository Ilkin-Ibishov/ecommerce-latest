import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { processLock } from "@supabase/supabase-js";
import { GUEST_MODE_FLAG_KEY } from "./session-guard";

// #670: on an Android phone the browser-wide Web Lock that supabase-js takes by default was never granted, so every
// read waited for good. The store client must keep its session lock inside the tab, and in guest mode keep no
// session at all.

const createBrowserClient = vi.hoisted(() => vi.fn(() => ({ auth: {} })));
vi.mock("@supabase/ssr", () => ({ createBrowserClient }));

type AuthOptions = { lock?: unknown; persistSession?: boolean };
const authOptions = () => ((createBrowserClient.mock.calls[0] as unknown[])[2] as { auth?: AuthOptions }).auth;

function stubSessionStorage(values: Record<string, string>) {
  vi.stubGlobal("window", { sessionStorage: { getItem: (k: string) => values[k] ?? null } });
}

describe("store Supabase client", () => {
  beforeEach(() => {
    vi.resetModules();
    createBrowserClient.mockClear();
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("uses the in-tab lock, not the browser-wide Web Lock", async () => {
    stubSessionStorage({});
    const { createClient } = await import("./client");
    createClient();
    expect(createBrowserClient).toHaveBeenCalledTimes(1);
    expect(authOptions()?.lock).toBe(processLock);
    expect(authOptions()?.persistSession).toBeUndefined();
  });

  it("keeps no session in guest mode", async () => {
    stubSessionStorage({ [GUEST_MODE_FLAG_KEY]: "1" });
    const { createClient, isGuestMode } = await import("./client");
    expect(isGuestMode()).toBe(true);
    createClient();
    expect(authOptions()?.persistSession).toBe(false);
    expect(authOptions()?.lock).toBe(processLock);
  });
});
