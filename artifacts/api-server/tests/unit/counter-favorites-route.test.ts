import { describe, it, expect, vi, beforeEach, afterAll, beforeAll } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

// #578 the till's favourites through the real routes and the real guard; the database is a fake that records what was
// asked and answers what each test gives it. The limit, the order and the store scope are the database's:
// supabase/tests/counter_favorites.test.sql.
const mocks = vi.hoisted(() => ({ admin: null as unknown, permissions: new Set<string>(), audit: vi.fn() }));
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  requireTeam: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    Object.assign(req, { admin: mocks.admin, user: { id: "u1" }, userRole: "staff", permissions: mocks.permissions });
    next();
  },
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.audit }));
import favorites from "../../src/routes/admin/counter-favorites";
import lookup from "../../src/routes/admin/counter-lookup";

const WATCH = "00000000-0000-4000-8000-0000000000a1";
const CANDLE = "00000000-0000-4000-8000-0000000000a2";
type Call = { table: string; verb: string; args: unknown[] };
type Answer = { data?: unknown; error?: { code: string } | null };
let calls: Call[] = [];
let answers: Record<string, Answer>; // by "table verb", where the verb is select, insert or delete

const from = (table: string) => {
  let verb = "select";
  const chain: Record<string, unknown> = {
    then: (done: (r: unknown) => unknown) =>
      Promise.resolve({ data: null, error: null, ...answers[`${table} ${verb}`] }).then(done),
  };
  for (const name of ["select", "insert", "delete", "eq", "in", "ilike", "order", "limit"]) {
    chain[name] = (...args: unknown[]) => {
      if (name === "insert" || name === "delete") verb = name;
      calls.push({ table, verb: name, args });
      return chain;
    };
  }
  return chain;
};
const argsOf = (table: string, verb: string) => calls.filter((c) => c.table === table && c.verb === verb).map((c) => c.args);

const title = (lang_code: string, text: string) => ({ lang_code, title: text });
const LIST = [
  { product_id: WATCH, products: { sku: "W", price: 139, product_translations: [title("ru", "Часы"), title("az", "Qol saatı")],
    product_variants: [{ sku: "W-1", price: 145, is_default: true }, { sku: "W-2", price: "139.00", is_default: false }] } },
  { product_id: CANDLE, products: { sku: "C", price: 10, product_translations: [title("ru", "Свеча")], product_variants: [] } },
];
const ITEMS = [
  { product_id: WATCH, title: "Qol saatı", price_min: 139, price_max: 145 },
  { product_id: CANDLE, title: "Свеча", price_min: 10, price_max: 10 },
];

let server: Server;
let base: string;
beforeAll(async () => {
  server = express().use(express.json()).use(favorites).use(lookup).listen(0);
  await new Promise((done) => server.once("listening", done));
  base = `http://localhost:${(server.address() as AddressInfo).port}/admin/counter`;
});
afterAll(() => { server.close(); });
beforeEach(() => {
  calls = [];
  answers = { "counter_favorites select": { data: LIST } };
  mocks.audit.mockClear();
  mocks.permissions = new Set(["counter.view", "products.manage"]);
  mocks.admin = { from };
});

const send = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(`${base}${path}`, {
    method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};
const add = (product_id: unknown) => send("POST", "/favorites", { product_id });

describe("the till's favourites", () => {
  it("lists name and price only, oldest first: the AZ name, and a range when the variants differ", async () => {
    expect(await send("GET", "/favorites")).toEqual({ status: 200, body: { items: ITEMS } });
    expect(argsOf("counter_favorites", "order")).toEqual([["created_at"], ["product_id"]]);
  });

  it("names a product without a translation by the SKU the lookup would show", async () => {
    answers["counter_favorites select"] = { data: [{ ...LIST[0], products: { ...LIST[0].products, product_translations: [] } }] };
    expect((await send("GET", "/favorites")).body.items[0].title).toBe("W-1");
  });

  it("a seller reads the list and changes nothing; without the till's permission nothing opens", async () => {
    mocks.permissions = new Set(["counter.view", "counter.manage"]);
    expect((await send("GET", "/favorites")).status).toBe(200);
    expect((await add(WATCH)).status).toBe(403);
    expect((await send("DELETE", `/favorites/${WATCH}`)).status).toBe(403);
    mocks.permissions = new Set(["products.manage"]);
    expect((await send("GET", "/favorites")).status).toBe(403);
    expect(argsOf("counter_favorites", "insert")).toEqual([]);
    expect(argsOf("counter_favorites", "delete")).toEqual([]);
  });

  it("adding writes the product, one audit row, and answers with the new list", async () => {
    expect(await add(WATCH)).toEqual({ status: 200, body: { items: ITEMS } });
    expect(argsOf("counter_favorites", "insert")).toEqual([[{ product_id: WATCH }]]);
    expect(mocks.audit).toHaveBeenCalledTimes(1);
    expect(mocks.audit.mock.calls[0][0]).toMatchObject({ actorId: "u1", action: "add_counter_favorite", entityType: "product", entityId: WATCH });
  });

  it.each([
    ["already in the list", "23505", 200, { items: ITEMS }],
    ["not a product of this store", "23503", 404, { error: "not_found" }],
    ["a full list", "ST098", 409, { error: "favorites_full", code: "ST098" }],
  ])("adding %s changes nothing and is not audited", async (_name, code, status, body) => {
    answers["counter_favorites insert"] = { error: { code } };
    expect(await add(WATCH)).toEqual({ status, body });
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("removing is audited only when a row went; a product that is not in the list is no error", async () => {
    answers["counter_favorites delete"] = { data: [{ product_id: WATCH }] };
    expect(await send("DELETE", `/favorites/${WATCH}`)).toEqual({ status: 200, body: { items: ITEMS } });
    expect(argsOf("counter_favorites", "eq")).toEqual([["product_id", WATCH]]);
    expect(mocks.audit.mock.calls.map(([a]) => a.action)).toEqual(["remove_counter_favorite"]);
    answers["counter_favorites delete"] = { data: [] };
    expect((await send("DELETE", `/favorites/${WATCH}`)).status).toBe(200);
    expect(mocks.audit).toHaveBeenCalledTimes(1);
  });

  it("refuses an id that is not one, before the database", async () => {
    expect((await add("watch")).status).toBe(400);
    expect((await add(undefined)).status).toBe(400);
    expect((await send("DELETE", "/favorites/watch")).status).toBe(400);
    expect(calls).toEqual([]);
  });
});

describe("GET /admin/counter/lookup by product", () => {
  const variant = (id: string) => ({ id, product_id: WATCH, sku: id, price: "145.00", on_hand: "0", products: null, variant_option_values: [] });

  it("needs exactly one of q and product_id", async () => {
    for (const query of ["", `?q=watch&product_id=${WATCH}`, "?product_id=watch", "?q="]) {
      expect((await send("GET", `/lookup${query}`)).status, query).toBe(400);
    }
    expect(calls).toEqual([]);
  });

  it("gives every variant in the product's order, past the search's 20, one unit each, without a text search", async () => {
    const ids = Array.from({ length: 25 }, (_, i) => `v${i}`);
    // The first read is the ordered ids, the second the details, which come back in another order.
    answers["product_variants select"] = { get data() { return argsOf("product_variants", "in").length ? ids.map(variant).reverse() : ids.map((id) => ({ id })); } };
    answers["product_variant_availability select"] = { data: [{ variant_id: "v0", available_quantity: "0", reserved_quantity: "2" }] };
    answers["reservations select"] = { data: [{ variant_id: "v0", reservation_number: "R-1", customer_name: null, quantity: 2 }] };
    const { status, body } = await send("GET", `/lookup?product_id=${WATCH}`);
    expect(status).toBe(200);
    expect(body.matched_by).toBe("product");
    expect(body.items.map((i: { variant_id: string }) => i.variant_id)).toEqual(ids);
    expect(new Set(body.items.map((i: { pack_quantity: number }) => i.pack_quantity))).toEqual(new Set([1]));
    expect(body.items[0]).toMatchObject({ price: 145, on_hand: 0, available: 0, reserved_quantity: 2, reservations: [{ reservation_number: "R-1", customer_name: "" }] });
    expect(argsOf("product_variants", "eq")).toEqual([["product_id", WATCH]]);
    expect(argsOf("product_variants", "order")).toEqual([["sort_order"], ["id"]]);
    expect(argsOf("product_variants", "limit")).toEqual([]);
    expect(calls.some((c) => c.table === "variant_barcodes" || c.verb === "ilike")).toBe(false);
  });

  it("a deleted product gives no items", async () => {
    answers["product_variants select"] = { data: [] };
    expect(await send("GET", `/lookup?product_id=${WATCH}`)).toEqual({ status: 200, body: { matched_by: "product", items: [] } });
  });
});
