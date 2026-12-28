import { describe, it, expect, vi, beforeEach, afterAll, beforeAll } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

// A till line's own discount through the real route: how it is priced, what post_counter_sale gets, and what the lists
// ask for. The database's own answers (ST096, ST097, the limit) are in supabase/tests/till_line_discount.test.sql.
const mocks = vi.hoisted(() => ({ admin: null as unknown, permissions: new Set<string>() }));
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  requireTeam: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    Object.assign(req, { admin: mocks.admin, user: { id: "u1" }, userRole: "staff", permissions: mocks.permissions });
    next();
  },
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: vi.fn() }));
import router from "../../src/routes/admin/counter-sales";

const VASE = "00000000-0000-4000-8000-0000000000a1";
const CANDLE = "00000000-0000-4000-8000-0000000000a2";
const BOX = "00000000-0000-4000-8000-0000000000a3";
type Posted = { p_sale: { total_amount: number; owner_discount: number; lines: Record<string, unknown>[] }; p_payload_hash: string };
let posted: Posted[] = [];
let queries: { table: string; columns: string; or?: string }[] = [];

// The few query-builder calls these routes make; every filter answers with no rows but the gift box lookup.
const query = (table: string) => {
  const q = { table, columns: "", or: undefined as string | undefined };
  queries.push(q);
  const rows = () => (table === "product_variants" ? [{ id: BOX, price: "65.00" }] : []);
  const chain: Record<string, unknown> = {
    select: (columns: string) => { q.columns = columns; return chain; },
    or: (filter: string) => { q.or = filter; return chain; },
    then: (done: (r: unknown) => unknown) => Promise.resolve({ data: rows(), count: 0, error: null }).then(done),
  };
  for (const name of ["in", "eq", "order", "limit", "range", "gte", "lte"]) chain[name] = () => chain;
  return chain;
};

let server: Server;
let base: string;
beforeAll(async () => {
  server = express().use(express.json()).use(router).listen(0);
  await new Promise((done) => server.once("listening", done));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); });
beforeEach(() => {
  posted = [];
  queries = [];
  mocks.permissions = new Set(["counter.view", "counter.manage"]);
  mocks.admin = {
    from: query,
    rpc: async (_name: string, args: Posted) => { posted.push(args); return { data: { status: "posted", replayed: false }, error: null }; },
  };
});

const post = async (lines: object[], owner_discount = 0) => {
  const res = await fetch(`${base}/admin/counter/sales`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: "00000000-0000-4000-8000-0000000000f1", sold_at: "2026-12-22T10:00:00Z", payment_method: "cash", displayed_total: 0, owner_discount, lines }),
  });
  return res.status;
};
const vase = { variant_id: VASE, quantity: 1, charged_unit_price: 100 };
const candle = { variant_id: CANDLE, quantity: 3, charged_unit_price: 10 };

describe("POST /admin/counter/sales with a line discount", () => {
  it("prices the line first, sends what was typed, and leaves the amount to the database", async () => {
    expect(await post([vase, { ...candle, discount_type: "percent", discount_value: 10 }], 7)).toBe(201);
    const { p_sale } = posted[0];
    expect(p_sale).toMatchObject({ total_amount: 120, owner_discount: 7 });
    expect(p_sale.lines[0]).toEqual({ line_no: 1, ...vase, bundle_id: null, net_line_total: 94.49 });
    expect(p_sale.lines[1]).toEqual({ line_no: 2, ...candle, bundle_id: null, net_line_total: 25.51, discount_type: "percent", discount_value: 10 });
  });

  it("passes half a pair and a gift box discount on, so the database refuses them", async () => {
    await post([{ ...candle, discount_value: 5 }]);
    expect(posted[0].p_sale.lines[0]).toMatchObject({ discount_value: 5, net_line_total: 30 });
    expect(posted[0].p_sale.lines[0]).not.toHaveProperty("discount_type");
    await post([{ variant_id: BOX, quantity: 1, charged_unit_price: 65, discount_type: "amount", discount_value: 5 }]);
    expect(posted[1].p_sale.lines[0]).toMatchObject({ discount_type: "amount", discount_value: 5, net_line_total: 60 });
  });

  it("a different discount is a different sale, the same one hashes the same", async () => {
    const with10 = [{ ...candle, discount_type: "percent", discount_value: 10 }];
    await post(with10);
    await post(with10);
    await post([{ ...candle, discount_type: "percent", discount_value: 11 }]);
    expect(posted[0].p_payload_hash).toBe(posted[1].p_payload_hash);
    expect(posted[2].p_payload_hash).not.toBe(posted[0].p_payload_hash);
  });
});

describe("GET lists", () => {
  it("the owner's list asks for discounted lines too, a seller's for none, and the flagged list leaves them out", async () => {
    await fetch(`${base}/admin/counter/sales`);
    expect(queries[0].columns).not.toContain("counter_sale_lines");
    expect(queries[0].or).toBeUndefined();
    mocks.permissions.add("money.view");
    queries = [];
    await fetch(`${base}/admin/counter/sales`);
    expect(queries[0].columns).toContain("discount_type, discount_value, line_discount");
    expect(queries[0].or).toContain("line_discount.gt.0");
    queries = [];
    expect((await fetch(`${base}/admin/counter/flagged`)).status).toBe(200);
    expect(queries.find((q) => q.table === "counter_sale_lines")?.or).not.toContain("line_discount");
  });
});
