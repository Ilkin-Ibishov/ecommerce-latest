import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

const mocks = vi.hoisted(() => ({
  adminFromSpy: vi.fn(),
  rpcSpy: vi.fn(),
  fetchSpy: vi.fn(),
}));

vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: () => ({
    from: (table: string) => {
      mocks.adminFromSpy(table);
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      };
    },
    rpc: mocks.rpcSpy,
  }),
  getSupabase: () => ({}),
}));

vi.mock("../../src/lib/ip-block", () => ({
  ipCodeGateApplies: () => false,
  passIpCodeGate: async () => true,
}));

vi.mock("../../src/middlewares/rateLimits", () => ({
  authRateLimit: (_q: unknown, _s: unknown, n: () => void) => n(),
  authPhoneRateLimit: (_q: unknown, _s: unknown, n: () => void) => n(),
}));

vi.mock("../../src/middlewares/ip-block", () => ({
  ipBlockGuard: (_q: unknown, _s: unknown, n: () => void) => n(),
}));

import { _resetDevOtpStore, devGetLastOTP, requestOTP, verifyOTP } from "../../src/lib/otp";
import { sendWhatsAppOTP } from "../../src/lib/whatsapp";
import { DEFAULT_STORE_ID } from "../../src/lib/request-store";
import publicSignupRouter from "../../src/routes/public-signup";

const PHONE = "+994501234567";
const realFetch = globalThis.fetch;

describe("S16 A4: platform sign-up OTP namespace & platform WhatsApp sender", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    _resetDevOtpStore();
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("PLATFORM_DOMAIN", "satio.az");
    vi.stubEnv("ULTRAMSG_INSTANCE", "platform-inst");
    vi.stubEnv("ULTRAMSG_TOKEN", "platform-tok");
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith("http://127.0.0.1:")) return realFetch(input, init);
      return mocks.fetchSpy(url, init);
    });
    mocks.fetchSpy.mockResolvedValue(new Response(JSON.stringify({ sent: "true" }), { status: 200 }));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("isolates sign-up OTPs from store #1 sign-in OTPs in both directions", async () => {
    const signupIssued = await requestOTP(DEFAULT_STORE_ID, PHONE, "signup");
    expect(signupIssued.allowed).toBe(true);
    const signupCode = devGetLastOTP(DEFAULT_STORE_ID, PHONE, "signup")!;
    expect(signupCode).toBeTruthy();

    // Sign-up code verifies in signup namespace, and MUST NOT verify store #1 sign-in
    expect(await verifyOTP(DEFAULT_STORE_ID, PHONE, signupCode)).toEqual({
      valid: false,
      reason: "not_found_or_expired",
    });
    expect(await verifyOTP(DEFAULT_STORE_ID, PHONE, signupCode, "signup")).toEqual({ valid: true });

    // Store #1 code verifies in store #1, and MUST NOT verify sign-up
    const storeIssued = await requestOTP(DEFAULT_STORE_ID, PHONE);
    expect(storeIssued.allowed).toBe(true);
    const storeCode = devGetLastOTP(DEFAULT_STORE_ID, PHONE)!;
    expect(await verifyOTP(DEFAULT_STORE_ID, PHONE, storeCode, "signup")).toEqual({
      valid: false,
      reason: "not_found_or_expired",
    });
    expect(await verifyOTP(DEFAULT_STORE_ID, PHONE, storeCode)).toEqual({ valid: true });
  });

  it("passes namespaced p_phone to production OTP RPCs", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.resetModules();
    mocks.rpcSpy.mockImplementation(async (fn: string) =>
      fn === "request_otp_code" ? { data: { allowed: true }, error: null } : { data: { valid: true }, error: null },
    );
    const otp = await import("../../src/lib/otp");
    await otp.requestOTP(DEFAULT_STORE_ID, PHONE, "signup");
    await otp.verifyOTP(DEFAULT_STORE_ID, PHONE, "123456", "signup");

    expect(mocks.rpcSpy).toHaveBeenNthCalledWith(
      1,
      "request_otp_code",
      expect.objectContaining({ p_store_id: DEFAULT_STORE_ID, p_phone: `signup:${PHONE}` }),
    );
    expect(mocks.rpcSpy).toHaveBeenNthCalledWith(
      2,
      "consume_otp_attempt",
      expect.objectContaining({ p_store_id: DEFAULT_STORE_ID, p_phone: `signup:${PHONE}` }),
    );
  });

  it("sends platform sign-up OTPs through platform credentials and domain name without reading store #1", async () => {
    const res = await sendWhatsAppOTP(null, PHONE, "654321");
    expect(res).toEqual({ ok: true });
    expect(mocks.adminFromSpy).not.toHaveBeenCalled();
    expect(mocks.fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = mocks.fetchSpy.mock.calls[0] as [string, { body: string }];
    expect(url).toBe("https://api.ultramsg.com/platform-inst/messages/chat");
    expect(init.body).toContain("satio.az:");
    expect(init.body).toContain("654321");
  });

  it("POST /public/signup/otp issues under signup namespace and calls platform sender", async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as unknown as { log: Record<string, () => void> }).log = { info: () => {}, warn: () => {}, error: () => {} };
      next();
    });
    app.use(publicSignupRouter);
    let server!: Server;
    await new Promise<void>((r) => { server = app.listen(0, () => r()); });
    const port = (server.address() as AddressInfo).port;
    try {
      const r = await realFetch(`http://127.0.0.1:${port}/public/signup/otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: PHONE }),
      });
      expect(r.status).toBe(200);
      expect(devGetLastOTP(DEFAULT_STORE_ID, PHONE)).toBeNull();
      expect(devGetLastOTP(DEFAULT_STORE_ID, PHONE, "signup")).toMatch(/^\d{6}$/);
      expect(mocks.adminFromSpy).not.toHaveBeenCalledWith("messaging_credentials");
      expect(mocks.adminFromSpy).not.toHaveBeenCalledWith("site_settings");
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
