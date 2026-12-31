import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  adminFromSpy: vi.fn(),
  role: "admin" as "admin" | "staff",
  userId: "owner-1",
}));

vi.mock("../../src/middlewares/requireTeam", async (importOriginal) =>
  (await import("./helpers/team-mock")).teamMock(await importOriginal(), (await import("./helpers/session-stub")).session),
);
vi.mock("./helpers/session-stub", () => ({
  session: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = { from: mocks.adminFromSpy };
    req.user = { id: mocks.userId };
    req.userRole = mocks.role;
    next();
  },
}));

import returnsRouter from "../../src/routes/admin/returns";

type Handle = (req: unknown, res: unknown, next: (e?: unknown) => void) => unknown;

async function invokeGet(query: Record<string, string> = {}) {
  const stack = (returnsRouter as unknown as {
    stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: Handle }> } }>;
  }).stack;
  const layer = stack.find((l) => l.route?.path === "/admin/returns" && l.route.methods.get);
  if (!layer?.route) throw new Error("Missing GET /admin/returns");
  let status = 200;
  let body: unknown;
  let sent = false;
  const req = { headers: {}, query, params: {}, body: {}, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  const res = {
    status(c: number) { status = c; return this; },
    json(b: unknown) { body = b; sent = true; return this; },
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

interface SpyLog {
  eq: unknown[][];
  or: unknown[][];
  gte: unknown[][];
  lte: unknown[][];
  range: unknown[][];
}

function makeChain(
  results: Record<string, { data?: unknown; count?: number; error?: unknown }>,
  spies: Record<string, SpyLog>,
) {
  return (table: string) => {
    const log = (spies[table] ??= { eq: [], or: [], gte: [], lte: [], range: [] });
    const res = results[table] ?? { data: [], count: 0, error: null };
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (...a: unknown[]) => { log.eq.push(a); return chain; },
      or: (...a: unknown[]) => { log.or.push(a); return chain; },
      gte: (...a: unknown[]) => { log.gte.push(a); return chain; },
      lte: (...a: unknown[]) => { log.lte.push(a); return chain; },
      order: () => chain,
      limit: () => chain,
      range: (...a: unknown[]) => { log.range.push(a); return chain; },
      then: (resolve: (v: unknown) => void) => resolve({ data: res.data ?? [], count: res.count ?? 0, error: res.error ?? null }),
    };
    return chain;
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.role = "admin";
  mocks.userId = "owner-1";
});

describe("GET /admin/returns paging and search (#354)", () => {
  it("applies default pagination (limit 50, offset 0), flattens numbers, and returns { items, total }", async () => {
    const spies: Record<string, SpyLog> = {};
    mocks.adminFromSpy.mockImplementation(
      makeChain(
        {
          customer_returns: {
            count: 42,
            data: [
              { id: "r-1", return_number: 9, source: "counter_sale", sale_id: "s-1", order_id: null, status: "needs_owner", refund_total: 12, created_at: "2026-12-20T10:00:00Z", created_by: "u-1", counter_sales: { sale_number: 125 }, orders: null },
              { id: "r-2", return_number: 8, source: "order", sale_id: null, order_id: "o-1", status: "posted", refund_total: 30, created_at: "2026-12-19T10:00:00Z", created_by: "u-1", counter_sales: null, orders: { order_number: 1001 } },
            ],
          },
        },
        spies,
      ),
    );

    const res = await invokeGet({ status: "needs_owner" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: [
        expect.objectContaining({ id: "r-1", sale_number: 125, order_number: null }),
        expect.objectContaining({ id: "r-2", sale_number: null, order_number: 1001 }),
      ],
      total: 42,
    });
    expect(spies.customer_returns.range[0]).toEqual([0, 49]);
    expect(spies.customer_returns.eq).toContainEqual(["status", "needs_owner"]);
  });

  it("validates pagination bounds and status enum", async () => {
    expect((await invokeGet({ limit: "201" })).status).toBe(400);
    expect((await invokeGet({ limit: "0" })).status).toBe(400);
    expect((await invokeGet({ offset: "-1" })).status).toBe(400);
    expect((await invokeGet({ status: "nope" })).status).toBe(400);
    expect(mocks.adminFromSpy).not.toHaveBeenCalled();

    const spies: Record<string, SpyLog> = {};
    mocks.adminFromSpy.mockImplementation(makeChain({ customer_returns: { data: [], count: 0 } }, spies));
    const ok = await invokeGet({ limit: "25", offset: "50" });
    expect(ok.status).toBe(200);
    expect(spies.customer_returns.range[0]).toEqual([50, 74]);
  });

  it("searches by receipt number (#125) and order number (1001)", async () => {
    const spiesSale: Record<string, SpyLog> = {};
    mocks.adminFromSpy.mockImplementation(
      makeChain(
        {
          counter_sales: { data: [{ id: "sale-125" }] },
          orders: { data: [] },
          customer_returns: { data: [{ id: "r-s", return_number: 1, source: "counter_sale", sale_id: "sale-125", order_id: null, status: "posted", refund_total: 5, counter_sales: { sale_number: 125 }, orders: null }], count: 1 },
        },
        spiesSale,
      ),
    );
    const bySale = await invokeGet({ q: "#125" });
    expect(bySale.status).toBe(200);
    expect(spiesSale.counter_sales.eq).toContainEqual(["sale_number", 125]);
    // Order numbers start at 1001 (parseOrderNumberSearch), so a small receipt number never queries orders.
    expect(spiesSale.orders).toBeUndefined();
    expect(spiesSale.customer_returns.or).toContainEqual(["sale_id.in.(sale-125)"]);

    const spiesOrder: Record<string, SpyLog> = {};
    mocks.adminFromSpy.mockImplementation(
      makeChain(
        {
          counter_sales: { data: [] },
          orders: { data: [{ id: "ord-1001" }] },
          customer_returns: { data: [{ id: "r-o", return_number: 2, source: "order", sale_id: null, order_id: "ord-1001", status: "posted", refund_total: 15, counter_sales: null, orders: { order_number: 1001 } }], count: 1 },
        },
        spiesOrder,
      ),
    );
    const byOrder = await invokeGet({ q: "1001" });
    expect(byOrder.status).toBe(200);
    expect(spiesOrder.orders.eq).toContainEqual(["order_number", 1001]);
    expect(spiesOrder.customer_returns.or).toContainEqual(["order_id.in.(ord-1001)"]);
  });

  it("matches a full uuid against the order and the sale", async () => {
    const spies: Record<string, SpyLog> = {};
    mocks.adminFromSpy.mockImplementation(makeChain({ customer_returns: { data: [], count: 0 } }, spies));
    const id = "3F2C1A00-1111-4222-8333-444455556666";
    expect((await invokeGet({ q: id })).status).toBe(200);
    const lower = id.toLowerCase();
    expect(spies.customer_returns.or).toContainEqual([`order_id.eq.${lower},sale_id.eq.${lower}`]);
    expect(spies.counter_sales).toBeUndefined();
  });

  it("an 8-digit search is both a number and an old short order code", async () => {
    const spies: Record<string, SpyLog> = {};
    mocks.adminFromSpy.mockImplementation(
      makeChain({ counter_sales: { data: [] }, orders: { data: [] }, customer_returns: { data: [], count: 0 } }, spies),
    );
    expect((await invokeGet({ q: "12345678" })).status).toBe(200);
    expect(spies.counter_sales.eq).toContainEqual(["sale_number", 12345678]);
    expect(spies.orders.eq).toContainEqual(["order_number", 12345678]);
    expect(spies.customer_returns.or).toContainEqual([
      "and(order_id.gte.12345678-0000-0000-0000-000000000000,order_id.lte.12345678-ffff-ffff-ffff-ffffffffffff)",
    ]);
  });

  it("supports 8-char hex short order IDs and returns empty for unmatched or non-matching queries", async () => {
    const spiesHex: Record<string, SpyLog> = {};
    mocks.adminFromSpy.mockImplementation(makeChain({ customer_returns: { data: [], count: 0 } }, spiesHex));
    const hexRes = await invokeGet({ q: "#3F2C1A00" });
    expect(hexRes.status).toBe(200);
    expect(spiesHex.customer_returns.or).toContainEqual([
      "and(order_id.gte.3f2c1a00-0000-0000-0000-000000000000,order_id.lte.3f2c1a00-ffff-ffff-ffff-ffffffffffff)",
    ]);

    mocks.adminFromSpy.mockClear();
    const nonNumeric = await invokeGet({ q: "not-a-number" });
    expect(nonNumeric).toEqual({ status: 200, body: { items: [], total: 0 } });
    expect(mocks.adminFromSpy).not.toHaveBeenCalled();

    const spiesMiss: Record<string, SpyLog> = {};
    mocks.adminFromSpy.mockImplementation(makeChain({ counter_sales: { data: [] }, orders: { data: [] } }, spiesMiss));
    const miss = await invokeGet({ q: "999999" });
    expect(miss).toEqual({ status: 200, body: { items: [], total: 0 } });
    expect(spiesMiss.customer_returns).toBeUndefined();
  });

  it("restricts sellers without refunds.approve to their own returns even when searching", async () => {
    mocks.role = "staff";
    mocks.userId = "seller-7";
    const spies: Record<string, SpyLog> = {};
    mocks.adminFromSpy.mockImplementation(
      makeChain({ counter_sales: { data: [{ id: "sale-1" }] }, orders: { data: [] }, customer_returns: { data: [], count: 0 } }, spies),
    );
    const res = await invokeGet({ q: "125" });
    expect(res.status).toBe(200);
    expect(spies.customer_returns.eq).toContainEqual(["created_by", "seller-7"]);
  });
});
