import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response, NextFunction } from "express";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  writeAuditSpy: vi.fn(),
}));

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireStaffOrAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireStaffOrAdmin")).requireStaffOrAdmin));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = { id: "admin-1" };
    next();
  },
}));
vi.mock("../../src/middlewares/requireStaffOrAdmin", () => ({
  requireStaffOrAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = { id: "admin-1" };
    req.userRole = "admin";
    next();
  },
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));

import suppliersRouter from "../../src/routes/admin/suppliers";
import stocktakesRouter from "../../src/routes/admin/stocktakes";
import { computeStocktakeVariance } from "../../src/lib/stocktake-variance";

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: Request, res: Response, next: NextFunction) => unknown }> };
}

async function invoke(router: unknown, method: "post" | "delete", path: string, opts: { params?: Record<string, string>; body?: unknown }) {
  const stack = (router as { stack?: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === path && l.route.methods[method]);
  if (!layer?.route) throw new Error(`Missing ${method} ${path}`);
  let status = 200;
  let body: unknown;
  let sent = false;
  const req = { params: opts.params ?? {}, body: opts.body ?? {}, query: {}, headers: {}, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } } as unknown as Request;
  const res = { status(c: number) { status = c; return this; }, json(p: unknown) { body = p; sent = true; return this; } } as unknown as Response;
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled && !sent) break;
  }
  return { status, body: body as Record<string, unknown> };
}

beforeEach(() => vi.clearAllMocks());

describe("STK-012, STK-017, STK-022 API fixes", () => {
  it("STK-012: DELETE /admin/suppliers/:id refuses with 409 when referenced by goods_receipts and allows unreferenced delete", async () => {
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "goods_receipts") return { select: () => ({ eq: () => ({ limit: async () => ({ data: [{ id: "gr-1" }], error: null }) }) }) };
        throw new Error(`Must not delete from ${table}`);
      },
    };
    const r409 = await invoke(suppliersRouter, "delete", "/admin/suppliers/:id", { params: { id: "sup-1" } });
    expect(r409.status).toBe(409);

    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "goods_receipts") return { select: () => ({ eq: () => ({ limit: async () => ({ data: [], error: null }) }) }) };
        if (table === "suppliers") return { delete: () => ({ eq: () => ({ select: async () => ({ data: [{ id: "sup-2" }], error: null }) }) }) };
        throw new Error(`Unexpected ${table}`);
      },
    };
    const r200 = await invoke(suppliersRouter, "delete", "/admin/suppliers/:id", { params: { id: "sup-2" } });
    expect(r200.status).toBe(200);
  });

  it("STK-022: POST /admin/stocktakes omits client-side stocktake_number so DB sequence default generates it", async () => {
    let insertedPayload: Record<string, unknown> | null = null;
    mocks.mockAdmin = {
      from: () => ({
        insert: (p: Record<string, unknown>) => {
          insertedPayload = p;
          return { select: () => ({ single: async () => ({ data: { id: "st-1", stocktake_number: "ST-1000001" }, error: null }) }) };
        },
      }),
    };
    const res = await invoke(stocktakesRouter, "post", "/admin/stocktakes", { body: { title: "Shelf Count" } });
    expect(res.status).toBe(201);
    expect(insertedPayload).not.toBeNull();
    expect("stocktake_number" in insertedPayload!).toBe(false);
  });

  it("STK-017: variance counts only track_stock=true variants", async () => {
    const pvFilters: Array<[string, unknown]> = [];
    const mockVarianceDb = {
      from: (table: string) => {
        const filters: Array<[string, unknown]> = [];
        let headCount = false;
        const b: Record<string, unknown> = {
          select: (_cols: string, opts?: { count?: string }) => { if (opts?.count === "exact") headCount = true; return b; },
          eq: (col: string, val: unknown) => { filters.push([col, val]); if (table === "product_variants") pvFilters.push([col, val]); return b; },
          in: () => b,
          single: async () => ({ data: { id: "st-1", status: "draft", is_opening_count: false }, error: null }),
          then: (resolve: (v: unknown) => void) => {
            if (headCount) {
              const tracksOnly = filters.some(([c, v]) => c === "track_stock" && v === true);
              resolve({ count: tracksOnly ? 1 : 2, data: null, error: null });
              return;
            }
            if (table === "stocktake_lines") resolve({ data: [{ id: "l1", stocktake_id: "st-1", variant_id: "v1", counter_id: "u1", counted_quantity: 5, created_at: "2026-12-01T10:00:00Z" }], error: null });
            else if (table === "stocktake_line_snapshots") resolve({ data: [{ line_id: "l1", snapshot_on_hand: 5, captured_at: "2026-12-01T10:00:00Z" }], error: null });
            else if (table === "product_variants") resolve({ data: [{ id: "v1", sku: "SKU1", on_hand: 5, products: { product_translations: [{ lang_code: "az", title: "Çay" }, { lang_code: "en", title: "Tea" }] } }], error: null });
            else resolve({ data: [], error: null });
          },
        };
        return b;
      },
    };
    const report = await computeStocktakeVariance(mockVarianceDb as never, "st-1");
    expect(pvFilters).toContainEqual(["track_stock", true]);
    expect(report.summary.uncounted_variants_count).toBe(0);
    expect(report.items[0].product_translations).toHaveLength(2);
  });
});
