import { describe, it, expect, vi, afterEach } from "vitest";
import type { Request, Response } from "express";

vi.mock("../../src/lib/control-plane-supabase", () => ({
  getControlPlaneSupabase: vi.fn(),
}));
vi.mock("../../src/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import * as controlPlane from "../../src/lib/control-plane-supabase";
import { logger } from "../../src/lib/logger";
import { sendWithCredentials } from "../../src/lib/whatsapp";
import { verifyUltraMsg } from "../../src/lib/messaging-credentials";
import { findCustomHostname } from "../../src/lib/platform/own-domain-cloudflare";
import storeFeedRouter from "../../src/routes/platform/store-feed";
import { deriveStoreCredential } from "../../src/lib/platform/store-credential";

const mockedGetCp = vi.mocked(controlPlane.getControlPlaneSupabase);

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

  it("verifyUltraMsg passes an AbortSignal timeout", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: { accountStatus: { status: "authenticated" } } }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchSpy);

    expect(await verifyUltraMsg("inst1", "tok1")).toBe(true);
    const init = fetchSpy.mock.calls[0][1] as RequestInit;
    expect(init?.signal).toBeInstanceOf(AbortSignal);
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

describe("store-feed SQL tenant scoping (#738)", () => {
  it("filters platform_notification_targets and reads by store_id", async () => {
    const prevMaster = process.env.PLATFORM_SECRET_MASTER;
    process.env.PLATFORM_SECRET_MASTER = "test-master-secret-32-bytes-long";
    const storeId = "22222222-2222-4222-8222-222222222222";
    const eqCalls: Array<[string, string, unknown]> = [];

    mockedGetCp.mockReturnValue({
      from: (table: string) => {
        if (table === "stores") {
          return {
            select: () => ({
              or: () => ({
                limit: () => ({
                  maybeSingle: async () => ({
                    data: { id: "cp-1", shared_store_id: storeId, per_store_credential_hash: "shared", platform_status: "active" },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: async (col: string, val: unknown) => {
              eqCalls.push([table, col, val]);
              return { data: [], error: null };
            },
            then: (resolve: (v: { data: unknown[]; error: null }) => unknown) => resolve({ data: [], error: null }),
          }),
        };
      },
    } as never);

    const layer = (storeFeedRouter as unknown as {
      stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: Request, res: Response) => Promise<void> }> } }>;
    }).stack.find((l) => l.route?.path === "/platform/store-feed/notifications" && l.route.methods.get);
    const handler = layer!.route!.stack[layer!.route!.stack.length - 1].handle;

    const res = { statusCode: 200, body: undefined as unknown, status(c: number) { this.statusCode = c; return this; }, json(p: unknown) { this.body = p; return this; } };
    const req = { headers: { "x-store-id": storeId, authorization: `Bearer ${deriveStoreCredential(storeId)}` } } as unknown as Request;
    await handler(req, res as unknown as Response);

    expect(res.statusCode).toBe(200);
    expect(eqCalls).toEqual([
      ["platform_notification_targets", "store_id", "cp-1"],
      ["platform_notification_reads", "store_id", "cp-1"],
    ]);

    if (prevMaster === undefined) delete process.env.PLATFORM_SECRET_MASTER;
    else process.env.PLATFORM_SECRET_MASTER = prevMaster;
  });
});
