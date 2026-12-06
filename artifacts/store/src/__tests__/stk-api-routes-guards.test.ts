import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response, NextFunction, Router } from "express";
import { computeStocktakeVariance } from "../../../api-server/src/lib/stocktake-variance";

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
        limit: () => b,
        single: async () => exec(),
        maybeSingle: async () => exec(),
        then: (resolve: (val: unknown) => void) => resolve(exec()),
      };
      return b;
    },
  };
}

describe("STK API route guards, scoping, and write error checks", () => {
  beforeEach(() => vi.clearAllMocks());

  it("API-002: requireStaffOrAdmin returns 500 (not 403) when users profile query errors", async () => {
    mockAuth.adminClient = makeTableDb({
      users: () => ({ data: null, error: { message: "column users.name does not exist", code: "42703" } }),
    });
    const { requireStaffOrAdmin } = await import("../../../api-server/src/middlewares/requireStaffOrAdmin");
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
    const next = vi.fn();
    await requireStaffOrAdmin(
      { headers: { authorization: "Bearer tok" }, log: { error: vi.fn() } } as unknown as Request,
      res as unknown as Response,
      next,
    );
    expect(res.status).toHaveBeenCalledWith(500);
    expect(next).not.toHaveBeenCalled();
  });

  it("STK-003/STK-005: computeStocktakeVariance throws on lines error, maps users.full_name, and loads opening costs", async () => {
    const errAdmin = makeTableDb({
      stocktakes: () => ({ data: { id: "st-1", status: "draft", is_opening_count: true }, error: null }),
      stocktake_lines: () => ({ data: null, error: { message: "column does not exist" } }),
    });
    await expect(computeStocktakeVariance(errAdmin as never, "st-1")).rejects.toThrow(/column does not exist/i);

    const okAdmin = makeTableDb({
      stocktakes: () => ({ data: { id: "st-1", status: "draft", is_opening_count: true }, error: null }),
      stocktake_lines: () => ({
        data: [{ id: "l1", stocktake_id: "st-1", variant_id: "v1", counter_id: "u1", counted_quantity: 5, location_note: "A", created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z", users: { full_name: "Nigar" } }],
        error: null,
      }),
      stocktake_line_snapshots: () => ({ data: [{ line_id: "l1", snapshot_on_hand: 0, captured_at: "2026-12-01T10:00:00Z" }], error: null }),
      stocktake_resolutions: () => ({ data: [], error: null }),
      product_variants: () => ({
        data: [{ id: "v1", sku: "SKU-1", on_hand: 0, products: { product_translations: [{ lang_code: "az", title: "Çaydan" }], product_categories: [{ categories: { slug: "kitchen", category_translations: [{ lang_code: "az", title: "Mətbəx" }] } }] } }],
        error: null,
      }),
      variant_costs: () => ({ data: [], error: null }),
      stocktake_opening_costs: () => ({ data: [{ variant_id: "v1", opening_unit_cost: 18.5 }], error: null }),
      stock_movements: () => ({ data: [], error: null }),
    });
    const report = await computeStocktakeVariance(okAdmin as never, "st-1");
    expect(report.items[0].product_title).toBe("Çaydan");
    expect(report.items[0].category_name).toBe("Mətbəx");
    expect(report.items[0].contributing_lines[0].counter_name).toBe("Nigar");
    expect(report.items[0].opening_unit_cost).toBe(18.5);
    expect(report.items[0].unit_cost).toBe(18.5);
  });

  it("STK-004/API-003: receipt-lines PATCH/DELETE reject line belonging to another (posted) receipt with 404", async () => {
    const { default: receiptLinesRouter } = await import("../../../api-server/src/routes/admin/receipt-lines");
    const db = makeTableDb({
      goods_receipts: () => ({ data: { status: "draft" }, error: null }),
      goods_receipt_lines: (op, filters) => {
        const scoped = filters.some(([m, c, v]) => m === "eq" && c === "receipt_id" && v === "draft-1");
        if (op === "select") return { data: scoped ? null : { id: "posted-line" }, error: null };
        return { data: scoped ? [] : [{ id: "posted-line" }], error: null };
      },
      goods_receipt_line_costs: () => ({ data: null, error: null }),
    });

    const patchRes = await invokeRoute(receiptLinesRouter, "patch", "/admin/receipts/:id/lines/:lineId", {
      params: { id: "draft-1", lineId: "posted-line" },
      body: { quantity: 99, unit_cost: 0 },
      admin: db,
    });
    expect(patchRes.status).toBe(404);
    expect(db._calls.some((c) => c.table === "goods_receipt_line_costs")).toBe(false);

    const delRes = await invokeRoute(receiptLinesRouter, "delete", "/admin/receipts/:id/lines/:lineId", {
      params: { id: "draft-1", lineId: "posted-line" },
      admin: db,
    });
    expect(delRes.status).toBe(404);
  });

  it("STK-004/API-003: stocktake-lines PATCH/DELETE reject line belonging to another stocktake with 404", async () => {
    const { default: stocktakeLinesRouter } = await import("../../../api-server/src/routes/admin/stocktake-lines");
    const db = makeTableDb({
      stocktakes: () => ({ data: { status: "draft" }, error: null }),
      stocktake_lines: (_op, filters) => {
        const scoped = filters.some(([m, c, v]) => m === "eq" && c === "stocktake_id" && v === "st-draft");
        return { data: scoped ? null : { id: "posted-st-line", counter_id: mockAuth.user.id }, error: null };
      },
    });

    const patchRes = await invokeRoute(stocktakeLinesRouter, "patch", "/admin/stocktakes/:id/lines/:lineId", {
      params: { id: "st-draft", lineId: "posted-st-line" },
      body: { counted_quantity: 5 },
      admin: db,
    });
    expect(patchRes.status).toBe(404);

    const delRes = await invokeRoute(stocktakeLinesRouter, "delete", "/admin/stocktakes/:id/lines/:lineId", {
      params: { id: "st-draft", lineId: "posted-st-line" },
      admin: db,
    });
    expect(delRes.status).toBe(404);
  });

  it("STK-005 & API-006: opening-costs validates >=0 finite numbers, and receipt/supplier writes surface DB errors", async () => {
    const { default: stocktakesRouter } = await import("../../../api-server/src/routes/admin/stocktakes");
    const { default: receiptsRouter } = await import("../../../api-server/src/routes/admin/receipts");
    const { default: receiptLinesRouter } = await import("../../../api-server/src/routes/admin/receipt-lines");
    const { default: suppliersRouter } = await import("../../../api-server/src/routes/admin/suppliers");

    const openDb = makeTableDb({ stocktakes: () => ({ data: { status: "draft", is_opening_count: true }, error: null }) });
    const badCost = await invokeRoute(stocktakesRouter, "post", "/admin/stocktakes/:id/opening-costs", {
      params: { id: "st-1" },
      body: { costs: [{ variant_id: "22222222-2222-4222-8222-222222222222", opening_unit_cost: -5 }] },
      admin: openDb,
    });
    expect(badCost.status).toBe(400);

    const errReceiptDb = makeTableDb({
      goods_receipts: (op) => ({ data: op === "insert" ? { id: "r1", receipt_number: "GR-1" } : { status: "draft" }, error: null }),
      goods_receipt_costs: () => ({ data: null, error: { message: "check violation" } }),
    });
    expect((await invokeRoute(receiptsRouter, "post", "/admin/receipts", { body: { additional_costs: 10 }, admin: errReceiptDb })).status).toBe(400);

    const errLineDb = makeTableDb({
      goods_receipts: () => ({ data: { status: "draft" }, error: null }),
      goods_receipt_lines: () => ({ data: { id: "l1" }, error: null }),
      goods_receipt_line_costs: () => ({ data: null, error: { message: "cost write failed" } }),
    });
    expect((await invokeRoute(receiptLinesRouter, "patch", "/admin/receipts/:id/lines/:lineId", {
      params: { id: "r1", lineId: "l1" },
      body: { unit_cost: 12 },
      admin: errLineDb,
    })).status).toBe(400);

    const supDb = makeTableDb({
      goods_receipts: () => ({ data: [], error: null }),
      suppliers: () => ({ data: [], error: null }),
    });
    expect((await invokeRoute(suppliersRouter, "delete", "/admin/suppliers/:id", { params: { id: "missing" }, admin: supDb })).status).toBe(404);
  });
});
