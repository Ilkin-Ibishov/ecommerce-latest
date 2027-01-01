import { describe, it, expect, vi, beforeEach } from "vitest";

// #367: every service-role client names its scope. A store id becomes the x-store-id header the database
// holds writes to; PLATFORM_SCOPE sends none; anything else throws instead of meaning "every store".
const mocks = vi.hoisted(() => {
  process.env.SUPABASE_URL ||= "http://127.0.0.1:54321";
  process.env.SUPABASE_SERVICE_ROLE_KEY ||= "test-service-role-key";
  return { createClient: vi.fn((_url: string, _key: string, opts: unknown) => ({ opts })) };
});
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));

import { getAdminSupabase } from "../../src/lib/supabase";
import { PLATFORM_SCOPE } from "../../src/lib/service-scope";

const STORE = "0b5e7c1a-1111-4abc-8def-000000000367";
const headersOf = () =>
  (mocks.createClient.mock.calls.at(-1)?.[2] as { global?: { headers?: Record<string, string> } })?.global?.headers;

describe("getAdminSupabase scope (#367)", () => {
  beforeEach(() => mocks.createClient.mockClear());

  it("sends the store id as x-store-id", () => {
    getAdminSupabase(STORE);
    expect(headersOf()).toEqual({ "x-store-id": STORE });
  });

  it("sends no store for PLATFORM_SCOPE", () => {
    getAdminSupabase(PLATFORM_SCOPE);
    expect(mocks.createClient).toHaveBeenCalledTimes(1);
    expect(headersOf()).toBeUndefined();
  });

  it.each([["an empty string", ""], ["a non-uuid", "store-1"], ["undefined", undefined]])(
    "throws for %s instead of making a client for every store",
    (_label, scope) => {
      expect(() => getAdminSupabase(scope as never)).toThrow(/store id or PLATFORM_SCOPE/);
      expect(mocks.createClient).not.toHaveBeenCalled();
    },
  );
});
