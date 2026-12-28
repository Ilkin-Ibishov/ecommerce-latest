import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("../../src/lib/control-plane-supabase", () => ({
  getControlPlaneSupabase: vi.fn(),
}));
vi.mock("../../src/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { logger } from "../../src/lib/logger";
import { sendWithCredentials } from "../../src/lib/whatsapp";
import { verifyUltraMsg } from "../../src/lib/messaging-credentials";
import { findCustomHostname } from "../../src/lib/platform/own-domain-cloudflare";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("REL-01 outbound fetch timeouts & WhatsApp logger", () => {
  it("sendWithCredentials (UltraMsg) passes an AbortSignal timeout and avoids console.*", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(new Response(JSON.stringify({ sent: "true" }), { status: 200 }));
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
    const consoleErr = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", fetchSpy);

    const res = await sendWithCredentials(
      { provider: "ultramsg", instanceId: "inst1", token: "tok1", source: "store" },
      "+994501234567",
      "Hello",
    );
    expect(res).toEqual({ ok: true });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const init = fetchSpy.mock.calls[0][1] as RequestInit;
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(consoleLog).not.toHaveBeenCalled();
    expect(consoleErr).not.toHaveBeenCalled();
  });

  it("sendWithCredentials logs mock sends via Pino without phone/message", async () => {
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
    const res = await sendWithCredentials(null, "+994501234567", "Secret OTP 123456");
    expect(res).toEqual({ ok: true });
    expect(consoleLog).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith({ provider: "mock" }, "WhatsApp mock send skipped");
  });

  it("verifyUltraMsg passes an AbortSignal timeout and returns ok when authenticated", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: { accountStatus: { status: "authenticated" } } }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchSpy);

    expect(await verifyUltraMsg("inst1", "tok1")).toBe("ok");
    const init = fetchSpy.mock.calls[0][1] as RequestInit;
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("verifyUltraMsg returns unreachable when the fetch times out (AbortError)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("timed out", "AbortError")));

    expect(await verifyUltraMsg("inst1", "tok1")).toBe("unreachable");
  });

  it("verifyUltraMsg returns invalid when UltraMsg answers without an authenticated account", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: { accountStatus: { status: "not authenticated" } } }), { status: 200 })),
    );

    expect(await verifyUltraMsg("inst1", "tok1")).toBe("invalid");
  });

  it("own-domain-cloudflare passes an AbortSignal timeout to its fetch impl", async () => {
    let seenSignal: unknown;
    const f = (async (_url: string, init?: RequestInit) => {
      seenSignal = init?.signal;
      return new Response(JSON.stringify({ success: true, result: [] }), { status: 200 });
    }) as typeof fetch;

    await findCustomHostname({ token: "t", zoneId: "z1", cnameTarget: "customers.satio.website" }, "shop.az", f);
    expect(seenSignal).toBeInstanceOf(AbortSignal);
  });
});
