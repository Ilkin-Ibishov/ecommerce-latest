import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response, NextFunction, Router } from "express";

const mockAuth = vi.hoisted(() => ({
  user: { id: "11111111-1111-4111-8111-111111111111" },
  adminClient: null as unknown,
}));

vi.mock("../../../api-server/src/lib/supabase", () => ({
  getSupabase: () => ({ auth: { getUser: async () => ({ data: { user: mockAuth.user }, error: null }) } }),
  getAdminSupabase: () => mockAuth.adminClient,
  requireAdmin: async () => ({ user: mockAuth.user, admin: mockAuth.adminClient }),
}));

vi.mock("../../../api-server/src/lib/audit", () => ({ writeAudit: vi.fn() }));

async function invokeRoute(
  router: Router,
  method: "get" | "post" | "patch" | "delete",
  pathPattern: string,
  opts: { params?: Record<string, string>; body?: unknown; userRole?: "admin" | "staff"; admin: unknown },
): Promise<{ status: number; body: unknown }> {
  type Layer = { route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: Request, res: Response, next: NextFunction) => unknown }> } };
  const layer = (router as unknown as { stack: Layer[] }).stack.find((l) => l.route?.path === pathPattern && l.route.methods[method]);
  if (!layer?.route) throw new Error(`Route not found: ${method.toUpperCase()} ${pathPattern}`);

  let statusCode = 200;
  let body: unknown;
  const res = {
    status(code: number) { statusCode = code; return this; },
    json(payload: unknown) { body = payload; return this; },
  } as unknown as Response;
  const req = {
    params: opts.params ?? {},
    body: opts.body ?? {},
    query: {},
    headers: { authorization: "Bearer test-token" },
    user: mockAuth.user,
    userRole: opts.userRole ?? "admin",
    admin: opts.admin,
    log: { error: vi.fn(), info: vi.fn() },
  } as unknown as Request;

  await layer.route.stack[layer.route.stack.length - 1].handle(req, res, vi.fn());
  return { status: statusCode, body };
}

type TableHandler = (op: string, filters: Array<[string, string, unknown]>, payload?: unknown) => { data: unknown; error: { message: string; code?: string } | null };

function makeTableDb(handlers: Record<string, TableHandler>) {
  const calls: Array<{ table: string; op: string; filters: Array<[string, string, unknown]>; payload?: unknown }> = [];
  return {
    _calls: calls,
    from(table: string) {
      let op = "select";
      let payload: unknown;
      const filters: Array<[string, string, unknown]> = [];
      const exec = () => {
        calls.push({ table, op, filters: [...filters], payload });
        return handlers[table] ? handlers[table](op, filters, payload) : { data: null, error: null };
      };
      const b = {
        select: () => b,
        insert: (p: unknown) => { op = "insert"; payload = p; return b; },
        update: (p: unknown) => { op = "update"; payload = p; return b; },
        upsert: (p: unknown) => { op = "upsert"; payload = p; return b; },
        delete: () => { op = "delete"; return b; },
        eq: (c: string, v: unknown) => { filters.push(["eq", c, v]); return b; },
        in: (c: string, v: unknown) => { filters.push(["in", c, v]); return b; },
        order: () => b,
        single: async () => exec(),
        maybeSingle: async () => exec(),
        then: (resolve: (val: unknown) => void) => resolve(exec()),
      };
      return b;
    },
  };
}

const V_COUNTED = "22222222-2222-4222-8222-222222222222";
const V_UNCOUNTED = "33333333-3333-4333-8333-333333333333";
const L_FOREIGN = "44444444-4444-4444-8444-444444444444";

describe("STK stocktake audit fixes — opening-costs, resolve, line cleanup, status codes", () => {
  beforeEach(() => vi.clearAllMocks());

  it("opening-costs rejects uncounted variant_id (400), non-draft (400), non-opening (400), and accepts counted variant (200)", async () => {
    const { default: stocktakesRouter } = await import("../../../api-server/src/routes/admin/stocktakes");

    const uncountedDb = makeTableDb({
      stocktakes: () => ({ data: { status: "draft", is_opening_count: true }, error: null }),
      stocktake_lines: () => ({ data: [{ variant_id: V_COUNTED }], error: null }),
      stocktake_opening_costs: () => ({ data: null, error: null }),
    });
    const r1 = await invokeRoute(stocktakesRouter, "post", "/admin/stocktakes/:id/opening-costs", {
      params: { id: "st-1" },
      body: { costs: [{ variant_id: V_UNCOUNTED, opening_unit_cost: 12 }] },
      admin: uncountedDb,
    });
    expect(r1.status).toBe(400);
    expect(uncountedDb._calls.some((c) => c.table === "stocktake_opening_costs")).toBe(false);

    const postedDb = makeTableDb({
      stocktakes: () => ({ data: { status: "posted", is_opening_count: true }, error: null }),
    });
    expect((await invokeRoute(stocktakesRouter, "post", "/admin/stocktakes/:id/opening-costs", {
      params: { id: "st-1" },
      body: { costs: [{ variant_id: V_COUNTED, opening_unit_cost: 12 }] },
      admin: postedDb,
    })).status).toBe(400);

    const regularDb = makeTableDb({
      stocktakes: () => ({ data: { status: "draft", is_opening_count: false }, error: null }),
    });
    expect((await invokeRoute(stocktakesRouter, "post", "/admin/stocktakes/:id/opening-costs", {
      params: { id: "st-1" },
      body: { costs: [{ variant_id: V_COUNTED, opening_unit_cost: 12 }] },
      admin: regularDb,
    })).status).toBe(400);

    const okRes = await invokeRoute(stocktakesRouter, "post", "/admin/stocktakes/:id/opening-costs", {
      params: { id: "st-1" },
      body: { costs: [{ variant_id: V_COUNTED, opening_unit_cost: 12 }] },
      admin: uncountedDb,
    });
    expect(okRes.status).toBe(200);
    expect(uncountedDb._calls.some((c) => c.table === "stocktake_opening_costs" && c.op === "upsert")).toBe(true);
  });

  it("DELETE stocktake line cleans up orphaned stocktake_opening_costs when last line for variant is removed", async () => {
    const { default: stocktakeLinesRouter } = await import("../../../api-server/src/routes/admin/stocktake-lines");

    let selectCount = 0;
    const db = makeTableDb({
      stocktakes: () => ({ data: { status: "draft" }, error: null }),
      stocktake_lines: (op) => {
        if (op === "select") {
          selectCount++;
          if (selectCount === 1) return { data: { id: "l1", counter_id: mockAuth.user.id, variant_id: V_COUNTED }, error: null };
          return { data: [], error: null };
        }
        return { data: [{ id: "l1" }], error: null };
      },
      stocktake_opening_costs: () => ({ data: null, error: null }),
    });

    const delRes = await invokeRoute(stocktakeLinesRouter, "delete", "/admin/stocktakes/:id/lines/:lineId", {
      params: { id: "st-1", lineId: "l1" },
      admin: db,
    });
    expect(delRes.status).toBe(200);
    const cleanup = db._calls.find((c) => c.table === "stocktake_opening_costs" && c.op === "delete");
    expect(cleanup).toBeTruthy();
    expect(cleanup?.filters).toContainEqual(["eq", "stocktake_id", "st-1"]);
    expect(cleanup?.filters).toContainEqual(["eq", "variant_id", V_COUNTED]);
  });

  it("resolve rejects missing (404), posted (400), and foreign chosen_line_id (400)", async () => {
    const { default: stocktakesRouter } = await import("../../../api-server/src/routes/admin/stocktakes");

    const missingDb = makeTableDb({ stocktakes: () => ({ data: null, error: null }) });
    expect((await invokeRoute(stocktakesRouter, "post", "/admin/stocktakes/:id/resolve", {
      params: { id: "missing" },
      body: { variant_id: V_COUNTED, resolution_type: "sum", resolved_quantity: 5 },
      admin: missingDb,
    })).status).toBe(404);

    const postedDb = makeTableDb({ stocktakes: () => ({ data: { status: "posted" }, error: null }) });
    expect((await invokeRoute(stocktakesRouter, "post", "/admin/stocktakes/:id/resolve", {
      params: { id: "st-posted" },
      body: { variant_id: V_COUNTED, resolution_type: "sum", resolved_quantity: 5 },
      admin: postedDb,
    })).status).toBe(400);

    const foreignLineDb = makeTableDb({
      stocktakes: () => ({ data: { status: "draft" }, error: null }),
      stocktake_lines: () => ({ data: null, error: null }),
    });
    const foreignRes = await invokeRoute(stocktakesRouter, "post", "/admin/stocktakes/:id/resolve", {
      params: { id: "st-draft" },
      body: { variant_id: V_COUNTED, resolution_type: "override", chosen_line_id: L_FOREIGN, resolved_quantity: 3 },
      admin: foreignLineDb,
    });
    expect(foreignRes.status).toBe(400);
    expect(foreignLineDb._calls.some((c) => c.table === "stocktake_resolutions")).toBe(false);
  });

  it("variance and POST stocktake lines return 404 for missing stocktake, and requireStaffOrAdmin returns 403 when profile is null", async () => {
    const { default: stocktakesRouter } = await import("../../../api-server/src/routes/admin/stocktakes");
    const { default: stocktakeLinesRouter } = await import("../../../api-server/src/routes/admin/stocktake-lines");
    const { requireStaffOrAdmin } = await import("../../../api-server/src/middlewares/requireStaffOrAdmin");

    const missingDb = makeTableDb({ stocktakes: () => ({ data: null, error: null }) });
    expect((await invokeRoute(stocktakesRouter, "get", "/admin/stocktakes/:id/variance", {
      params: { id: "missing" },
      admin: missingDb,
    })).status).toBe(404);

    expect((await invokeRoute(stocktakeLinesRouter, "post", "/admin/stocktakes/:id/lines", {
      params: { id: "missing" },
      body: { variant_id: V_COUNTED, counted_quantity: 2 },
      admin: missingDb,
    })).status).toBe(404);

    mockAuth.adminClient = makeTableDb({ users: () => ({ data: null, error: null }) });
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
    const next = vi.fn();
    await requireStaffOrAdmin(
      { headers: { authorization: "Bearer tok" }, store: { id: "s1", slug: "s", status: "active" }, log: { error: vi.fn() } } as unknown as Request,
      res as unknown as Response,
      next,
    );
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });
});
