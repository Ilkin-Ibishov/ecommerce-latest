import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response, NextFunction } from "express";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  sendStatusUpdateSpy: vi.fn(async () => ({ ok: true })),
  writeAuditSpy: vi.fn(),
}));

vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = { id: "admin-1" };
    req.storeId = DEFAULT_STORE_ID;
    next();
  },
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));
vi.mock("../../src/lib/whatsapp", () => ({
  sendWhatsAppOrderConfirmed: vi.fn(async () => ({ ok: true })),
  sendWhatsAppStatusUpdate: mocks.sendStatusUpdateSpy,
  sendWhatsAppDeliveryFeeSet: vi.fn(async () => ({ ok: true })),
  sendWhatsAppTestMessage: vi.fn(async () => ({ ok: true })),
  isWhatsAppConfigured: () => true,
  getWhatsAppInstance: () => "test",
}));

import whatsappRouter from "../../src/routes/admin/whatsapp";
import { DEFAULT_STORE_ID } from "../helpers/store.js";

interface RouteLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ handle: (req: Request, res: Response, next: NextFunction) => unknown }>;
  };
}

async function invokeRetry(id: string) {
  const stack = (whatsappRouter as unknown as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === "/admin/notifications/:id/retry" && l.route.methods.post);
  if (!layer?.route) throw new Error("retry route missing");
  let status = 200;
  let body: unknown;
  let sent = false;
  const req = { params: { id }, query: {}, body: {}, headers: {}, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } } as unknown as Request;
  const res = { status(c: number) { status = c; return this; }, json(p: unknown) { body = p; sent = true; return this; } } as unknown as Response;
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled && !sent) break;
  }
  return { status, body: (body ?? {}) as Record<string, unknown> };
}

beforeEach(() => vi.clearAllMocks());

describe("ORD-017: notification retry updates existing row atomically and rejects concurrent/non-failed retries", () => {
  it("retries failed notification once in-place without inserting a new row and returns 409 on second click", async () => {
    const row = {
      id: "notif-1",
      store_id: DEFAULT_STORE_ID,
      type: "status_changed",
      recipient: "+994501112233",
      payload: { order_id: "ord-1", status: "shipped" },
      status: "failed",
      attempts: 1,
      error_message: "timeout",
    };
    const inserts: unknown[] = [];
    const updates: Array<Record<string, unknown>> = [];

    mocks.mockAdmin = {
      from: (table: string) => {
        if (table !== "notifications") throw new Error(`Unexpected table ${table}`);
        return {
          insert: (payload: unknown) => { inserts.push(payload); return { select: () => ({ single: async () => ({ data: { id: "dup" }, error: null }) }) }; },
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { ...row }, error: null }),
            }),
          }),
          update: (patch: Record<string, unknown>) => {
            updates.push(patch);
            return {
              eq: (_c: string, _v: unknown) => ({
                eq: (_c2: string, statusFilter: unknown) => ({
                  select: () => ({
                    maybeSingle: async () => {
                      if (row.status !== statusFilter) return { data: null, error: null };
                      Object.assign(row, patch);
                      return { data: { ...row }, error: null };
                    },
                  }),
                }),
                then: (resolve: (val: unknown) => void) => {
                  Object.assign(row, patch);
                  resolve({ error: null });
                },
              }),
            };
          },
        };
      },
    };

    const [first, second] = await Promise.all([invokeRetry("notif-1"), invokeRetry("notif-1")]);
    const statuses = [first.status, second.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);
    expect(inserts).toHaveLength(0);
    expect(mocks.sendStatusUpdateSpy).toHaveBeenCalledTimes(1);
    expect(row.status).toBe("sent");
    expect(row.attempts).toBe(2);
    expect(updates.some((u) => u.status === "pending" && u.attempts === 2)).toBe(true);
    expect(updates.some((u) => u.status === "sent")).toBe(true);
  });

  it("returns 404 when notification is missing and 409 when status is already sent", async () => {
    mocks.mockAdmin = {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
    };
    expect((await invokeRetry("missing-id")).status).toBe(404);

    mocks.mockAdmin = {
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "n2", store_id: DEFAULT_STORE_ID, status: "sent", attempts: 1 }, error: null }) }) }),
      }),
    };
    expect((await invokeRetry("n2")).status).toBe(409);
    expect(mocks.sendStatusUpdateSpy).not.toHaveBeenCalled();
  });

  it("refuses to retry legacy order_confirmed and delivery_fee_set rows (#615 Part A)", async () => {
    for (const type of ["order_confirmed", "delivery_fee_set"]) {
      mocks.mockAdmin = {
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: `legacy-${type}`, store_id: DEFAULT_STORE_ID, type, status: "failed", payload: { order_id: "o1" }, attempts: 1 },
                error: null,
              }),
            }),
          }),
        }),
      };
      const res = await invokeRetry(`legacy-${type}`);
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("notification_disabled");
    }
    expect(mocks.sendStatusUpdateSpy).not.toHaveBeenCalled();
  });
});
