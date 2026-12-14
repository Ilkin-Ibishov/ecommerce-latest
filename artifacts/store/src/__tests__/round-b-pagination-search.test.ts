import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  escapeIlike,
  fetchAllPaged,
  parsePaginationQuery,
  quotePostgrestValue,
} from "../../../api-server/src/lib/pagination";
import { buildOrderSearchOrFilter, getOrders } from "@/lib/queries/orders";

const mocks = vi.hoisted(() => ({
  adminFromSpy: vi.fn(),
}));

vi.mock("../../../api-server/src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = { from: mocks.adminFromSpy };
    req.user = { id: "admin-1" };
    req.userRole = "admin";
    next();
  },
}));
vi.mock("../../../api-server/src/middlewares/requireStaffOrAdmin", () => ({
  requireStaffOrAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = { from: mocks.adminFromSpy };
    req.user = { id: "admin-1" };
    req.userRole = "admin";
    next();
  },
  ownerOnly: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import couponsRouter from "../../../api-server/src/routes/admin/coupons";
import reservationsRouter from "../../../api-server/src/routes/admin/reservations";
import counterSalesRouter from "../../../api-server/src/routes/admin/counter-sales";
import brandsRouter from "../../../api-server/src/routes/admin/brands-management";
import bundlesRouter from "../../../api-server/src/routes/admin/bundles";
import receiptsRouter from "../../../api-server/src/routes/admin/receipts";
import suppliersRouter from "../../../api-server/src/routes/admin/suppliers";
import stocktakesRouter from "../../../api-server/src/routes/admin/stocktakes";
import ordersRouter from "../../../api-server/src/routes/admin/orders";
import { computeStocktakeVariance } from "../../../api-server/src/lib/stocktake-variance";

async function invokeGet(routerObj: unknown, path: string, query: Record<string, string> = {}) {
  const stack = (routerObj as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: (e?: unknown) => void) => unknown }> } }> }).stack;
  const layer = stack.find((l) => l.route?.path === path && l.route.methods.get);
  if (!layer?.route) throw new Error(`Missing GET ${path}`);
  let status = 200;
  let body: unknown;
  let sent = false;
  const req = { headers: {}, query, params: {}, body: {}, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  const res = {
    status(c: number) { status = c; return this; },
    json(b: unknown) { body = b; sent = true; return this; },
    send(b: unknown) { body = b; sent = true; return this; },
    setHeader() { return this; },
  };
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, (e?: unknown) => { if (e) throw e; nextCalled = true; });
    if (!nextCalled && !sent) break;
  }
  return { status, body };
}

function makeChain(result: { data?: unknown; count?: number; error?: unknown }, spies?: { range?: unknown[]; eq?: unknown[]; or?: unknown[] }) {
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: (...a: unknown[]) => { spies?.eq?.push(a); return chain; },
    or: (...a: unknown[]) => { spies?.or?.push(a); return chain; },
    neq: () => chain, // S4: the holds lists leave out order holds
    ilike: () => chain,
    gte: () => chain,
    lte: () => chain,
    in: () => chain,
    order: () => chain,
    limit: () => chain,
    range: (...a: unknown[]) => { spies?.range?.push(a); return chain; },
    then: (resolve: (v: unknown) => void) => resolve({ data: result.data ?? [], count: result.count ?? 0, error: result.error ?? null }),
  };
  return chain;
}

beforeEach(() => vi.clearAllMocks());

describe("Round B: pagination, search escaping, and bounded queries", () => {
  it("parsePaginationQuery validates bounds and defaults; escapeIlike & quotePostgrestValue sanitize input", () => {
    expect(parsePaginationQuery({})).toEqual({ ok: true, data: { limit: 50, offset: 0, q: undefined } });
    expect(parsePaginationQuery({ limit: "25", offset: "50", q: "  abc  " })).toEqual({ ok: true, data: { limit: 25, offset: 50, q: "abc" } });
    expect(parsePaginationQuery({ limit: "0" }).ok).toBe(false);
    expect(parsePaginationQuery({ limit: "201" }).ok).toBe(false);
    expect(parsePaginationQuery({ offset: "-1" }).ok).toBe(false);
    expect(escapeIlike("50%_off\\x")).toBe("50\\%\\_off\\\\x");
    expect(quotePostgrestValue('Əliyev, Bakı (1) "test"')).toBe('"Əliyev, Bakı (1) \\"test\\""');
  });

  it("fetchAllPaged pages until a short page so >1000 rows are never truncated", async () => {
    const res = await fetchAllPaged<number>(async (from, to) => {
      const len = from === 0 ? 1000 : 1;
      return { data: Array.from({ length: len }, (_, i) => from + i), error: null };
    }, 1000);
    expect(res.error).toBeNull();
    expect(res.data).toHaveLength(1001);
  });

  it("ORD-013: getOrders quotes commas/parens, matches #ABCD1234 hex prefix, applies dates, and throws on error", async () => {
    const orFilter = buildOrderSearchOrFilter("Əliyev, Bakı (1)");
    expect(orFilter).toContain('"%' + "Əliyev, Bakı (1)" + '%"');
    expect(buildOrderSearchOrFilter("#ABCD1234")).toContain("and(id.gte.abcd1234-0000-0000-0000-000000000000,id.lte.abcd1234-ffff-ffff-ffff-ffffffffffff)");

    const spies = { range: [] as unknown[], eq: [] as unknown[], or: [] as unknown[] };
    const client = { from: () => makeChain({ data: [], count: 0, error: { message: "DB error" } }, spies) };
    await expect(getOrders(client as never, { offset: 25, limit: 25, search: "test", from: "2026-01-01", to: "2026-01-31" })).rejects.toEqual({ message: "DB error" });
    expect(spies.range[0]).toEqual([25, 49]);
  });

  it("API-001: admin list endpoints enforce limit/offset and return { items, total } (or stocktakes+total)", async () => {
    const listEndpoints: Array<[unknown, string, string]> = [
      [couponsRouter, "/admin/coupons", "items"],
      [reservationsRouter, "/admin/reservations", "items"],
      [counterSalesRouter, "/admin/counter/sales", "items"],
      [brandsRouter, "/admin/brands", "items"],
      [bundlesRouter, "/admin/bundles", "items"],
      [receiptsRouter, "/admin/receipts", "items"],
      [suppliersRouter, "/admin/suppliers", "items"],
      [stocktakesRouter, "/admin/stocktakes", "stocktakes"],
    ];
    for (const [routerObj, path, key] of listEndpoints) {
      const bad = await invokeGet(routerObj, path, { limit: "201" });
      expect(bad.status).toBe(400);
      const spies = { range: [] as unknown[] };
      mocks.adminFromSpy.mockImplementation(() => makeChain({ data: [], count: 42 }, spies));
      const ok = await invokeGet(routerObj, path, { limit: "25", offset: "50" });
      expect(ok.status).toBe(200);
      expect((ok.body as Record<string, unknown>)[key]).toEqual([]);
      expect((ok.body as Record<string, unknown>).total).toBe(42);
      expect(spies.range[0]).toEqual([50, 74]);
    }
  });

  it("API-001 & ORD-013: GET /admin/orders/export pages past 1000 rows and filters by q", async () => {
    let call = 0;
    const orSpies: unknown[] = [];
    mocks.adminFromSpy.mockImplementation(() =>
      makeChain(
        { data: call++ === 0 ? Array.from({ length: 1000 }, (_, i) => ({ id: `id-${i}`, status: "pending", total_azn: 10, created_at: "2026-01-01T00:00:00Z" })) : [{ id: "id-1000", status: "pending", total_azn: 10, created_at: "2026-01-01T00:00:00Z" }] },
        { or: orSpies },
      ),
    );
    const res = await invokeGet(ordersRouter, "/admin/orders/export", { q: "Ali, Baku" });
    expect(res.status).toBe(200);
    expect(String(res.body).split("\n")).toHaveLength(1002); // header + 1001 rows
    expect(orSpies.length).toBe(2);
  });

  it("STK-011: computeStocktakeVariance bounds stock_movements query to the count window", async () => {
    const movGte: unknown[] = [];
    const movLte: unknown[] = [];
    const fakeAdmin = {
      from: (table: string) => {
        const c: Record<string, unknown> = {
          select: () => c,
          eq: () => c,
          in: () => c,
          gte: (...a: unknown[]) => { if (table === "stock_movements") movGte.push(a); return c; },
          lte: (...a: unknown[]) => { if (table === "stock_movements") movLte.push(a); return c; },
          maybeSingle: async () => ({ data: { id: "st-1", is_opening_count: false }, error: null }),
          then: (resolve: (v: unknown) => void) => {
            if (table === "stocktake_lines") return resolve({ data: [{ id: "l1", variant_id: "v1", counter_id: "u1", counted_quantity: 5, created_at: "2026-05-01T10:15:00Z", updated_at: "2026-05-01T10:15:00Z" }], error: null });
            if (table === "stocktake_line_snapshots") return resolve({ data: [{ line_id: "l1", snapshot_on_hand: 5, captured_at: "2026-05-01T10:00:00Z" }], error: null });
            if (table === "product_variants") return resolve({ data: [{ id: "v1", sku: "SKU1", on_hand: 5, products: { product_translations: [{ lang_code: "az", title: "Item" }] } }], error: null });
            return resolve({ data: [], error: null });
          },
        };
        return c;
      },
    };
    await computeStocktakeVariance(fakeAdmin as never, "st-1");
    // S4 audit finding 5: the window follows the snapshots' captured_at, as post_stocktake does, widened by 1 ms.
    expect(movGte[0]).toEqual(["created_at", "2026-05-01T10:00:00.000Z"]);
    expect(movLte[0]).toEqual(["created_at", "2026-05-01T10:00:00.001Z"]);
  });
});
