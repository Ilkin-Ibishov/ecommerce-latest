import { describe, it, expect, vi, beforeEach, afterAll, beforeAll } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

// The till's search through the real route and the real guard. What it finds, the order, the limit of 20 and every field
// are the database's: supabase/tests/counter_lookup.test.sql. Here: one call to the database, and what is passed on.
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), permissions: new Set<string>() }));
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  requireTeam: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    Object.assign(req, { admin: { rpc: mocks.rpc }, user: { id: "u1" }, userRole: "staff", permissions: mocks.permissions });
    next();
  },
}));
import lookup from "../../src/routes/admin/counter-lookup";

const WATCH = "00000000-0000-4000-8000-0000000000a1";
const FOUND = { matched_by: "search", items: [{ variant_id: WATCH, title: "Qol saatı", price: 145 }] };

let server: Server;
let base: string;
beforeAll(async () => {
  server = express().use(express.json()).use(lookup).listen(0);
  await new Promise((done) => server.once("listening", done));
  base = `http://localhost:${(server.address() as AddressInfo).port}/admin/counter/lookup`;
});
afterAll(() => { server.close(); });
beforeEach(() => {
  mocks.rpc.mockReset().mockResolvedValue({ data: FOUND, error: null });
  mocks.permissions = new Set(["counter.view"]);
});

type Query = Record<string, string>;
const ways: [string, (q: Query) => Promise<Response>][] = [
  ["GET", (q) => fetch(`${base}?${new URLSearchParams(q)}`)],
  ["POST", (q) => fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(q) })],
];

describe.each(ways)("%s /admin/counter/lookup", (_method, ask) => {
  it("answers a text with one database call and passes the answer on", async () => {
    const res = await ask({ q: "  saat " });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(FOUND);
    expect(mocks.rpc.mock.calls).toEqual([["counter_lookup", { p_query: "saat", p_product_id: undefined }]]);
  });

  it("a favourite's tap asks by product", async () => {
    expect((await ask({ product_id: WATCH })).status).toBe(200);
    expect(mocks.rpc.mock.calls).toEqual([["counter_lookup", { p_query: undefined, p_product_id: WATCH }]]);
  });

  it("needs exactly one of q and product_id, before the database", async () => {
    for (const query of [{}, { q: "watch", product_id: WATCH }, { product_id: "watch" }, { q: "" }, { q: "x".repeat(101) }] as Query[]) {
      expect((await ask(query)).status, JSON.stringify(query)).toBe(400);
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("without the till's permission nothing is read", async () => {
    mocks.permissions = new Set(["products.manage"]);
    expect((await ask({ q: "saat" })).status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("a database error is a failed search, not an empty one, and its text stays inside", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "secret detail" } });
    const res = await ask({ q: "saat" });
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("secret detail");
  });
});
