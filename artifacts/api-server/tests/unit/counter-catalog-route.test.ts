import { describe, it, expect, vi, beforeEach, afterAll, beforeAll } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

// The till's left menu and its lists (TILL-1) through the real route and the real guard. Which categories and
// products, and every field, are the database's: supabase/tests/counter_catalog.test.sql. Here: one call to the
// database, and what is passed on.
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), permissions: new Set<string>() }));
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  requireTeam: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    Object.assign(req, { admin: { rpc: mocks.rpc }, user: { id: "u1" }, userRole: "staff", permissions: mocks.permissions });
    next();
  },
}));
import lookup from "../../src/routes/admin/counter-lookup";

const CATALOG = {
  categories: [{ id: "00000000-0000-4000-8000-0000000000c1", title: "Saatlar" }],
  products: [{
    product_id: "00000000-0000-4000-8000-0000000000a1", title: "Qol saatı", price_min: 139.5, price_max: 145,
    available: 4, variant_count: 2, category_ids: ["00000000-0000-4000-8000-0000000000c1"],
  }],
};

let server: Server;
let url: string;
beforeAll(async () => {
  server = express().use(express.json()).use(lookup).listen(0);
  await new Promise((done) => server.once("listening", done));
  url = `http://localhost:${(server.address() as AddressInfo).port}/admin/counter/catalog`;
});
afterAll(() => { server.close(); });
beforeEach(() => {
  mocks.rpc.mockReset().mockResolvedValue({ data: CATALOG, error: null });
  mocks.permissions = new Set(["counter.view"]);
});

describe("GET /admin/counter/catalog", () => {
  it("answers with one database call and passes the answer on", async () => {
    const res = await fetch(url);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(CATALOG);
    expect(mocks.rpc.mock.calls).toEqual([["counter_catalog"]]);
  });

  it("without the till's permission nothing is read", async () => {
    mocks.permissions = new Set(["products.manage"]);
    expect((await fetch(url)).status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("a database error is a failed read, not an empty catalogue, and its text stays inside", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "secret detail" } });
    const res = await fetch(url);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("secret detail");
  });
});
