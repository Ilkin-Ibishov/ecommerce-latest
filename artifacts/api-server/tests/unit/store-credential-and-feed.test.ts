import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { Request, Response } from "express";

vi.mock("../../src/lib/control-plane-supabase", () => ({
  getControlPlaneSupabase: vi.fn(),
}));

vi.mock("../../src/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import * as controlPlane from "../../src/lib/control-plane-supabase";
import storeFeedRouter from "../../src/routes/platform/store-feed";
import metricsRouter from "../../src/routes/platform/metrics";
import { deriveStoreCredential } from "../../src/lib/platform/store-credential";

const mockedGetCp = vi.mocked(controlPlane.getControlPlaneSupabase);

const CP_ROW_ID = "11111111-1111-4111-8111-111111111111";
const SHARED_STORE_ID = "22222222-2222-4222-8222-222222222222";

const SHARED_REGISTRY_ROW = {
  id: CP_ROW_ID,
  shared_store_id: SHARED_STORE_ID,
  per_store_credential_hash: "shared",
  platform_status: "active",
  metrics_endpoint_url: "https://api.example.test/api/store-metrics",
};

function getRouteHandler(router: unknown, method: "get" | "post", path: string) {
  const stack = (router as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: Request, res: Response) => Promise<void> }> } }> }).stack;
  for (const layer of stack) {
    if (layer.route && layer.route.path === path && layer.route.methods[method]) {
      const handlers = layer.route.stack;
      return handlers[handlers.length - 1].handle;
    }
  }
  throw new Error(`Handler not found: ${method.toUpperCase()} ${path}`);
}

function makeRes() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe("shared-store Per_Store_Credential fail-closed security (#136)", () => {
  const origMaster = process.env.PLATFORM_SECRET_MASTER;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    if (origMaster === undefined) delete process.env.PLATFORM_SECRET_MASTER;
    else process.env.PLATFORM_SECRET_MASTER = origMaster;
    vi.unstubAllGlobals();
  });

  it("rejects Bearer 'shared' on /platform/store-status when PLATFORM_SECRET_MASTER is unset", async () => {
    delete process.env.PLATFORM_SECRET_MASTER;
    mockedGetCp.mockReturnValue({
      from: () => ({
        select: () => ({
          or: () => ({
            limit: () => ({
              maybeSingle: async () => ({ data: SHARED_REGISTRY_ROW, error: null }),
            }),
          }),
        }),
      }),
    } as never);

    const req = {
      headers: { "x-store-id": SHARED_STORE_ID, authorization: "Bearer shared" },
    } as unknown as Request;
    const res = makeRes();

    await getRouteHandler(storeFeedRouter, "get", "/platform/store-status")(req, res as unknown as Response);
    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: "Forbidden" });
  });

  it("rejects Bearer 'shared' even when X-Store-Id passes control-plane row id while PLATFORM_SECRET_MASTER is set", async () => {
    process.env.PLATFORM_SECRET_MASTER = "test-master-secret-32-bytes-long";
    mockedGetCp.mockReturnValue({
      from: () => ({
        select: () => ({
          or: () => ({
            limit: () => ({
              maybeSingle: async () => ({ data: SHARED_REGISTRY_ROW, error: null }),
            }),
          }),
        }),
      }),
    } as never);

    const req = {
      headers: { "x-store-id": CP_ROW_ID, authorization: "Bearer shared" },
    } as unknown as Request;
    const res = makeRes();

    await getRouteHandler(storeFeedRouter, "get", "/platform/store-status")(req, res as unknown as Response);
    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: "Forbidden" });
  });

  it("accepts derived HMAC credential for shared store when PLATFORM_SECRET_MASTER is set", async () => {
    process.env.PLATFORM_SECRET_MASTER = "test-master-secret-32-bytes-long";
    const validBearer = deriveStoreCredential(SHARED_STORE_ID);
    mockedGetCp.mockReturnValue({
      from: () => ({
        select: () => ({
          or: () => ({
            limit: () => ({
              maybeSingle: async () => ({ data: SHARED_REGISTRY_ROW, error: null }),
            }),
          }),
        }),
      }),
    } as never);

    const req = {
      headers: { "x-store-id": SHARED_STORE_ID, authorization: `Bearer ${validBearer}` },
    } as unknown as Request;
    const res = makeRes();

    await getRouteHandler(storeFeedRouter, "get", "/platform/store-status")(req, res as unknown as Response);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ platform_status: "active" });
  });

  it("does not send Bearer 'shared' from /platform/metrics/poll when PLATFORM_SECRET_MASTER is unset", async () => {
    delete process.env.PLATFORM_SECRET_MASTER;
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const upserts: Array<Record<string, unknown>> = [];
    mockedGetCp.mockReturnValue({
      from: (table: string) => {
        if (table === "stores") {
          return { select: async () => ({ data: [SHARED_REGISTRY_ROW], error: null }) };
        }
        return {
          upsert: async (values: Record<string, unknown>) => {
            upserts.push(values);
            return { error: null };
          },
        };
      },
    } as never);

    const req = { headers: {}, log: { error: vi.fn(), warn: vi.fn() } } as unknown as Request;
    const res = makeRes();

    await getRouteHandler(metricsRouter, "post", "/platform/metrics/poll")(req, res as unknown as Response);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(res.body).toEqual({ polled: 1, succeeded: 0, failed: 1 });
    expect(upserts).toHaveLength(1);
    expect(upserts[0].available).toBe(false);
  });
});
