import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Request, Response, NextFunction } from "express";
import {
  captureServerEvent,
  flushPostHog,
  isServerFeatureEnabled,
  setPostHogServerClientForTests,
} from "../../src/lib/posthog";
import { reportRequestError } from "../../src/lib/observability";

const otpWhatsappMock = vi.hoisted(() => ({
  sendWhatsAppOTP: vi.fn(async () => ({ ok: true as const })),
}));
vi.mock("../../src/lib/whatsapp", () => ({ sendWhatsAppOTP: otpWhatsappMock.sendWhatsAppOTP }));

describe("backend PostHog wrapper", () => {
  const originalKey = process.env.POSTHOG_API_KEY;

  beforeEach(() => {
    setPostHogServerClientForTests(null);
    delete process.env.POSTHOG_API_KEY;
  });

  afterEach(() => {
    setPostHogServerClientForTests(null);
    if (originalKey === undefined) delete process.env.POSTHOG_API_KEY;
    else process.env.POSTHOG_API_KEY = originalKey;
  });

  it("is a complete no-op when POSTHOG_API_KEY is unset", async () => {
    captureServerEvent({ distinctId: "u1", event: "order_created", storeId: "s1" });
    expect(await isServerFeatureEnabled("new_flag", "u1")).toBe(false);
    await expect(flushPostHog(100)).resolves.toBeUndefined();
  });

  it("captures events with store_id, evaluates flags, and flushes on shutdown", async () => {
    process.env.POSTHOG_API_KEY = "phc_server_test";
    const mock = {
      capture: vi.fn(),
      isFeatureEnabled: vi.fn().mockResolvedValue(true),
      shutdown: vi.fn().mockResolvedValue(undefined),
    };
    setPostHogServerClientForTests(mock, "phc_server_test");

    captureServerEvent({
      distinctId: "user-uuid-1",
      event: "order_created",
      storeId: "store-uuid-1",
      properties: { total_amount: 42.5, item_count: 3 },
    });

    expect(mock.capture).toHaveBeenCalledWith({
      distinctId: "user-uuid-1",
      event: "order_created",
      properties: { store_id: "store-uuid-1", total_amount: 42.5, item_count: 3 },
    });

    expect(await isServerFeatureEnabled("pilot_feature", "user-uuid-1")).toBe(true);
    await flushPostHog(1500);
    expect(mock.shutdown).toHaveBeenCalledWith(1500);
  });

  it("swallows transport errors so analytics never fails a request", async () => {
    process.env.POSTHOG_API_KEY = "phc_server_test";
    const mock = {
      capture: vi.fn(() => {
        throw new Error("network down");
      }),
      isFeatureEnabled: vi.fn().mockRejectedValue(new Error("timeout")),
      shutdown: vi.fn().mockRejectedValue(new Error("shutdown failed")),
    };
    setPostHogServerClientForTests(mock, "phc_server_test");

    expect(() => captureServerEvent({ distinctId: "u1", event: "order_created" })).not.toThrow();
    expect(await isServerFeatureEnabled("flag_x", "u1")).toBe(false);
    await expect(flushPostHog(500)).resolves.toBeUndefined();
  });

  it("bridges reportRequestError to PostHog as PII-free server_error with request_id and route", () => {
    process.env.POSTHOG_API_KEY = "phc_server_test";
    const mock = {
      capture: vi.fn(),
      isFeatureEnabled: vi.fn().mockResolvedValue(false),
      shutdown: vi.fn().mockResolvedValue(undefined),
    };
    setPostHogServerClientForTests(mock, "phc_server_test");

    const err = Object.assign(new Error("DB failed for +994501234567 user@example.com"), {
      code: "23505",
      status: 500,
    });
    const fakeReq = {
      id: "req-srv-900",
      method: "POST",
      baseUrl: "/api",
      route: { path: "/orders" },
      store: { id: "store-uuid-9", slug: "gul" },
      authUser: { id: "user-uuid-9" },
    };
    reportRequestError(fakeReq as never, err);

    expect(mock.capture).toHaveBeenCalledWith({
      distinctId: "user-uuid-9",
      event: "server_error",
      properties: {
        store_id: "store-uuid-9",
        request_id: "req-srv-900",
        route: "POST /api/orders",
        error_code: "23505",
        status_code: 500,
      },
    });
    const serialized = JSON.stringify(mock.capture.mock.calls);
    expect(serialized).not.toContain("994501234567");
    expect(serialized).not.toContain("user@example.com");
    expect(serialized).not.toContain("DB failed");
  });

  it("emits PII-free otp_requested and otp_failed on /auth/otp routes without phone or OTP code", async () => {
    const origNodeEnv = process.env.NODE_ENV;
    const origBypass = process.env.E2E_DISABLE_AUTH_RATELIMIT;
    process.env.NODE_ENV = "development";
    process.env.E2E_DISABLE_AUTH_RATELIMIT = "1";
    process.env.POSTHOG_API_KEY = "phc_server_test";

    try {
      const mock = {
        capture: vi.fn(),
        isFeatureEnabled: vi.fn().mockResolvedValue(false),
        shutdown: vi.fn().mockResolvedValue(undefined),
      };
      setPostHogServerClientForTests(mock, "phc_server_test");

      const { default: authRouter } = await import("../../src/routes/auth");
      const otp = await import("../../src/lib/otp");
      otp._resetDevOtpStore();

      async function postRoute(path: string, body: unknown) {
        type Layer = { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: Request, res: Response, next: NextFunction) => unknown }> } };
        const layer = ((authRouter as unknown as { stack?: Layer[] }).stack ?? []).find((l) => l.route?.path === path && l.route.methods.post);
        if (!layer?.route) throw new Error(`Missing ${path}`);
        let status = 200;
        let sent = false;
        const req = {
          method: "POST", url: path, originalUrl: path, params: {}, query: {}, body, ip: "127.0.0.1", headers: {},
          store: { id: "00000000-0000-4000-8000-000000000001", slug: "", status: "active" },
          app: { get: () => false }, get: () => undefined, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
        } as unknown as Request;
        const res = {
          status(c: number) { status = c; return this; },
          json() { sent = true; return this; },
          send() { sent = true; return this; },
          setHeader() { return this; },
          getHeader() { return undefined; },
        } as unknown as Response;
        for (const h of layer.route.stack) {
          if (sent) break;
          let nextCalled = false;
          await h.handle(req, res, () => { nextCalled = true; });
          if (!nextCalled && !sent) break;
        }
        return status;
      }

      const phone = "+994507778899";
      expect(await postRoute("/auth/otp/request", { phone })).toBe(200);
      const issuedCode = otp.devGetLastOTP("00000000-0000-4000-8000-000000000001", phone)!;
      const wrongCode = issuedCode === "654321" ? "765432" : "654321";
      expect(await postRoute("/auth/otp/request", { phone })).toBe(429);
      expect(await postRoute("/auth/otp/verify", { phone, code: wrongCode })).toBe(400);

      const events = mock.capture.mock.calls.map((c) => c[0] as { event: string; properties: Record<string, unknown> });
      expect(events.map((e) => e.event)).toEqual(["otp_requested", "otp_failed", "otp_failed"]);
      expect(events[1]?.properties).toMatchObject({ stage: "request", reason: "cooldown" });
      expect(events[2]?.properties).toMatchObject({ stage: "verify" });
      const raw = JSON.stringify(events);
      expect(raw).not.toContain("994507778899");
      expect(raw).not.toContain(wrongCode);
      expect(raw).not.toContain(issuedCode);

      // Transient WhatsApp/UltraMsg send failure must emit otp_failed(delivery_failed), not otp_requested
      mock.capture.mockClear();
      otpWhatsappMock.sendWhatsAppOTP.mockResolvedValueOnce({ ok: false, error: "UltraMsg 500 for +994509998877" } as never);
      expect(await postRoute("/auth/otp/request", { phone: "+994509998877" })).toBe(200);
      const failEvents = mock.capture.mock.calls.map((c) => c[0] as { event: string; properties: Record<string, unknown> });
      expect(failEvents).toEqual([
        {
          distinctId: "store:00000000-0000-4000-8000-000000000001",
          event: "otp_failed",
          properties: {
            store_id: "00000000-0000-4000-8000-000000000001",
            stage: "request",
            reason: "delivery_failed",
          },
        },
      ]);
      expect(JSON.stringify(failEvents)).not.toContain("994509998877");
      expect(JSON.stringify(failEvents)).not.toContain("UltraMsg");
    } finally {
      process.env.NODE_ENV = origNodeEnv;
      if (origBypass === undefined) delete process.env.E2E_DISABLE_AUTH_RATELIMIT;
      else process.env.E2E_DISABLE_AUTH_RATELIMIT = origBypass;
    }
  });
});
