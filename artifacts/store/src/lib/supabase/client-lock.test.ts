import { describe, it, expect, vi } from "vitest";
import { processLock } from "@supabase/supabase-js";

// #670: on an Android phone the browser-wide Web Lock that supabase-js takes by default was never granted, so every
// read waited for good. The store client must keep its session lock inside the tab.

const createBrowserClient = vi.hoisted(() => vi.fn(() => ({ auth: {} })));
vi.mock("@supabase/ssr", () => ({ createBrowserClient }));

import { createClient } from "./client";

describe("store Supabase client", () => {
  it("uses the in-tab lock, not the browser-wide Web Lock", () => {
    createClient();
    expect(createBrowserClient).toHaveBeenCalledTimes(1);
    const options = (createBrowserClient.mock.calls[0] as unknown[])[2] as { auth?: { lock?: unknown } };
    expect(options.auth?.lock).toBe(processLock);
  });
});
