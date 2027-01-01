import { describe, it, expect, vi, afterEach } from "vitest";

const lookup = vi.hoisted(() => ({ row: null as unknown, calls: [] as string[] }));
vi.mock("../../src/lib/supabase", () => {
  const b: Record<string, unknown> = {
    select: () => b,
    ilike: (_c: string, v: string) => {
      lookup.calls.push(v);
      return b;
    },
    maybeSingle: async () => ({ data: lookup.row, error: null }),
  };
  return { getAdminSupabase: () => ({ from: () => b }), getSupabase: () => ({}) };
});

import { createOTP, verifyOTP, devGetLastOTP } from "../../src/lib/otp";
import { requestHostname, resolveRequestStore, DEFAULT_STORE_ID } from "../../src/lib/request-store";

const STORE_A = "00000000-0000-4000-8000-00000000000a";
const STORE_B = "00000000-0000-4000-8000-00000000000b";
const PHONE = "+994551112233";

afterEach(() => {
  vi.unstubAllEnvs();
  lookup.row = null;
  lookup.calls = [];
});

describe("OTP is keyed by store and phone", () => {
  it("a code issued for store A does not verify in store B", async () => {
    const code = await createOTP(STORE_A, PHONE);
    expect(devGetLastOTP(STORE_B, PHONE)).toBeNull();
    expect(await verifyOTP(STORE_B, PHONE, code)).toEqual({ valid: false, reason: "not_found_or_expired" });
    expect(await verifyOTP(STORE_A, PHONE, code)).toEqual({ valid: true });
  });

  it("the same phone holds separate codes in two stores", async () => {
    const a = await createOTP(STORE_A, PHONE);
    const b = await createOTP(STORE_B, PHONE);
    expect(devGetLastOTP(STORE_A, PHONE)).toBe(a);
    expect(devGetLastOTP(STORE_B, PHONE)).toBe(b);
  });
});

describe("resolveRequestStore", () => {
  it("reads the Origin host, then the Host header", () => {
    expect(requestHostname({ headers: { origin: "https://Shop.Example.com:8443", host: "api.x" } })).toBe("shop.example.com");
    expect(requestHostname({ headers: { host: "shop.example.com:5000" } })).toBe("shop.example.com");
  });

  it("without ALLOW_DEFAULT_STORE, does not fall back to a default store even outside production", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("ALLOW_DEFAULT_STORE", "");
    expect(await resolveRequestStore({ headers: {} })).toBeNull();
    expect(await resolveRequestStore({ headers: { "x-store-id": STORE_B } })).toBeNull();
  });

  it("when ALLOW_DEFAULT_STORE is enabled outside production, uses the first store or a valid X-Store-Id", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("ALLOW_DEFAULT_STORE", "1");
    expect(await resolveRequestStore({ headers: {} })).toEqual({ storeId: DEFAULT_STORE_ID });
    expect(await resolveRequestStore({ headers: { "x-store-id": STORE_B } })).toEqual({ storeId: STORE_B });
    expect(await resolveRequestStore({ headers: { "x-store-id": "nope" } })).toEqual({ storeId: DEFAULT_STORE_ID });
    vi.stubEnv("ALLOW_DEFAULT_STORE", "true");
    expect(await resolveRequestStore({ headers: {} })).toEqual({ storeId: DEFAULT_STORE_ID });
    expect(lookup.calls).toEqual([]);
  });

  it("in production only a verified domain of an active store resolves even if ALLOW_DEFAULT_STORE=1", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ALLOW_DEFAULT_STORE", "1");
    expect(await resolveRequestStore({ headers: {} })).toBeNull();
    const headers = { origin: "https://b.example.com" };
    lookup.row = { store_id: STORE_B, verified_at: "2026-12-01", stores: { status: "active" } };
    expect(await resolveRequestStore({ headers })).toEqual({ storeId: STORE_B });
    lookup.row = { store_id: STORE_B, verified_at: null, stores: { status: "active" } };
    expect(await resolveRequestStore({ headers })).toBeNull();
    lookup.row = { store_id: STORE_B, verified_at: "2026-12-01", stores: { status: "provisioning" } };
    expect(await resolveRequestStore({ headers })).toBeNull();
    lookup.row = null;
    expect(await resolveRequestStore({ headers })).toBeNull();
  });
});
