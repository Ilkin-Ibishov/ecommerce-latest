import { describe, it, expect, vi, afterEach } from "vitest";
import type { Request, Response } from "express";

vi.mock("../../src/lib/control-plane-supabase", () => ({
  getControlPlaneSupabase: vi.fn(),
}));
vi.mock("../../src/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import * as controlPlane from "../../src/lib/control-plane-supabase";
import storeFeedRouter from "../../src/routes/platform/store-feed";
import { deriveStoreCredential } from "../../src/lib/platform/store-credential";

const mockedGetCp = vi.mocked(controlPlane.getControlPlaneSupabase);

afterEach(() => {
  vi.clearAllMocks();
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
