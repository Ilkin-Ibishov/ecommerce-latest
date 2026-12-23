import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response, NextFunction, Router } from "express";

const mocks = vi.hoisted(() => ({
  user: { id: "11111111-1111-4111-8111-111111111111" },
  writeAuditSpy: vi.fn(),
}));

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's session mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("./helpers/session-stub")).session));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Request, _res: Response, next: NextFunction) => {
    req.user = mocks.user;
    req.userRole = "admin";
    next();
  },
}));
vi.mock("./helpers/session-stub", () => ({
  session: (req: Request, _res: Response, next: NextFunction) => {
    req.user = mocks.user;
    req.userRole = "admin";
    next();
  },
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));

import stocktakesRouter from "../../src/routes/admin/stocktakes";
import stocktakeLinesRouter from "../../src/routes/admin/stocktake-lines";
import receiptLinesRouter from "../../src/routes/admin/receipt-lines";

async function invoke(
  router: Router,
  method: "post" | "patch" | "delete",
  path: string,
  opts: { params?: Record<string, string>; body?: unknown; admin: unknown },
) {
  type Layer = {
    route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: Request, res: Response, next: NextFunction) => unknown }> };
  };
  const layer = (router as unknown as { stack: Layer[] }).stack.find((l) => l.route?.path === path && l.route.methods[method]);
  if (!layer?.route) throw new Error(`${method} ${path} missing`);
  let status = 200;
  let body: unknown;
  let sent = false;
  const req = {
    params: opts.params ?? {},
    body: opts.body ?? {},
    query: {},
    headers: {},
    user: mocks.user,
    userRole: "admin",
    admin: opts.admin,
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  } as unknown as Request;
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { body = p; sent = true; return this; },
  } as unknown as Response;
  for (const h of layer.route.stack) {
    if (sent) break;
    await h.handle(req, res, vi.fn());
  }
  return { status, body };
}

const V1 = "22222222-2222-4222-8222-222222222222";
const L1 = "33333333-3333-4333-8333-333333333333";

describe("STK-015: server-side stocktake resolution quantities and audit logging", () => {
  beforeEach(() => vi.clearAllMocks());

  it("POST /admin/stocktakes/:id/resolve ignores spoofed resolved_quantity for override and sum, and audits", async () => {
    // A holder object: TypeScript does not see the closure below assign a plain `let`, and narrows it to null.
    const upserted: { payload?: Record<string, unknown> } = {};
    const db = {
      from: (table: string) => {
        if (table === "stocktakes") {
          return {
            select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { status: "draft" }, error: null }) }) }),
          };
        }
        if (table === "stocktake_lines") {
          return {
            select: (cols: string) => {
              if (cols.includes("id, counted_quantity")) {
                return {
                  eq: () => ({
                    eq: () => ({
                      eq: () => ({
                        maybeSingle: async () => ({ data: { id: L1, counted_quantity: 7 }, error: null }),
                      }),
                    }),
                  }),
                };
              }
              return {
                eq: () => ({
                  eq: async () => ({
                    data: [
                      { counted_quantity: 7, created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z" },
                      { counted_quantity: 5, created_at: "2026-12-01T10:05:00Z", updated_at: "2026-12-01T10:05:00Z" },
                    ],
                    error: null,
                  }),
                }),
              };
            },
          };
        }
        if (table === "stocktake_resolutions") {
          return {
            upsert: async (p: Record<string, unknown>) => {
              upserted.payload = p;
              return { error: null };
            },
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };

    const overrideRes = await invoke(stocktakesRouter, "post", "/admin/stocktakes/:id/resolve", {
      params: { id: "st-1" },
      body: { variant_id: V1, resolution_type: "override", chosen_line_id: L1, resolved_quantity: 9999 },
      admin: db,
    });
    expect(overrideRes.status).toBe(200);
    expect(upserted.payload?.resolved_quantity).toBe(7);

    const sumRes = await invoke(stocktakesRouter, "post", "/admin/stocktakes/:id/resolve", {
      params: { id: "st-1" },
      body: { variant_id: V1, resolution_type: "sum", resolved_quantity: 1 },
      admin: db,
    });
    expect(sumRes.status).toBe(200);
    expect(upserted.payload?.resolved_quantity).toBe(12);
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(
      expect.objectContaining({ action: "resolve_stocktake_conflict", entityId: "st-1" }),
    );
  });

  it("audits stocktake create/update, stocktake-lines mutations, and receipt-lines mutations", async () => {
    const db = {
      from: (table: string) => {
        if (table === "stocktakes") {
          return {
            insert: () => ({ select: () => ({ single: async () => ({ data: { id: "st-1", title: "Count" }, error: null }) }) }),
            select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { status: "draft" }, error: null }) }) }),
            update: () => ({ eq: () => ({ eq: () => ({ select: () => ({ maybeSingle: async () => ({ data: { id: "st-1" }, error: null }) }) }) }) }),
          };
        }
        if (table === "product_variants") {
          return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { sku: "S1", track_stock: true, products: { product_translations: [] } }, error: null }) }) }) };
        }
        if (table === "users") {
          return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { full_name: "Ali" }, error: null }) }) }) };
        }
        if (table === "stocktake_lines") {
          return {
            insert: () => ({ select: () => ({ single: async () => ({ data: { id: "stl-1", variant_id: V1, counted_quantity: 4 }, error: null }) }) }),
            select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "stl-1", counter_id: mocks.user.id }, error: null }) }) }) }),
            update: () => ({ eq: () => ({ eq: () => ({ select: () => ({ maybeSingle: async () => ({ data: { id: "stl-1" }, error: null }) }) }) }) }),
          };
        }
        if (table === "goods_receipts") {
          return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { status: "draft" }, error: null }) }) }) };
        }
        if (table === "goods_receipt_lines") {
          return {
            delete: () => ({ eq: () => ({ eq: () => ({ select: async () => ({ data: [{ id: "grl-1" }], error: null }) }) }) }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
      rpc: async () => ({ data: { id: "grl-1", variant_id: V1, quantity: 3, previous_quantity: null, repeated: false }, error: null }),
    };

    expect((await invoke(stocktakesRouter, "post", "/admin/stocktakes", { body: { title: "Count" }, admin: db })).status).toBe(201);
    expect((await invoke(stocktakesRouter, "patch", "/admin/stocktakes/:id", { params: { id: "st-1" }, body: { title: "Renamed" }, admin: db })).status).toBe(200);
    expect((await invoke(stocktakeLinesRouter, "post", "/admin/stocktakes/:id/lines", { params: { id: "st-1" }, body: { variant_id: V1, counted_quantity: 4 }, admin: db })).status).toBe(201);
    expect((await invoke(stocktakeLinesRouter, "patch", "/admin/stocktakes/:id/lines/:lineId", { params: { id: "st-1", lineId: "stl-1" }, body: { counted_quantity: 5 }, admin: db })).status).toBe(200);
    expect((await invoke(receiptLinesRouter, "post", "/admin/receipts/:id/lines", { params: { id: "gr-1" }, body: { variant_id: V1, quantity: 3 }, admin: db })).status).toBe(201);
    expect((await invoke(receiptLinesRouter, "delete", "/admin/receipts/:id/lines/:lineId", { params: { id: "gr-1", lineId: "grl-1" }, admin: db })).status).toBe(200);

    const actions = mocks.writeAuditSpy.mock.calls.map((c) => (c[0] as { action: string }).action);
    expect(actions).toEqual([
      "create_stocktake",
      "update_stocktake",
      "add_stocktake_line",
      "update_stocktake_line",
      "add_goods_receipt_line",
      "delete_goods_receipt_line",
    ]);
  });
});
