import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

// S4 WP1: the courier units router (AC 7, 9). The database checks quantities, the owner and the store; this
// checks the router: the line must be on the order in the path, staff never see amounts, owner-only steps.
const h = vi.hoisted(() => {
  const init = () => ({
    role: "admin" as "admin" | "staff",
    lineOnOrder: true,
    lineError: null as { code?: string; message: string } | null,
    listError: null as { message: string } | null,
    rpcError: null as { code?: string; message: string } | null,
    rpcCalls: [] as Array<{ fn: string; params: Record<string, unknown> }>,
    rows: [
      { order_id: "o1", item_id: "i1", outstanding_quantity: 2, owed_amount: "3.33", waived_amount: "0" },
    ] as Array<Record<string, unknown>>,
  });
  const state = init();
  const writeAudit = vi.fn();
  return { state, writeAudit, reset: () => { Object.assign(state, init()); writeAudit.mockReset(); } };
});

function chain(result: () => { data: unknown; error: unknown }) {
  const c: Record<string, unknown> = {
    select: () => c, or: () => c, order: () => c, in: () => c, eq: () => c,
    limit: async () => result(),
    maybeSingle: async () => result(),
    then: (res: (v: unknown) => void) => res(result()),
  };
  return c;
}

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireStaffOrAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireStaffOrAdmin")).requireStaffOrAdmin));
vi.mock("../../src/middlewares/requireStaffOrAdmin", () => ({
  requireStaffOrAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void): void => {
    req.user = { id: "actor-1" };
    req.userRole = h.state.role;
    req.admin = {
      from(table: string) {
        if (table === "order_courier_balances") return chain(() => ({ data: h.state.rows, error: h.state.listError }));
        if (table === "orders") return chain(() => ({ data: [{ id: "o1", customer_name: "Aysel", status: "cancelled" }], error: null }));
        if (table === "order_items") {
          return chain(() => ({ data: h.state.lineOnOrder ? { id: "i1" } : null, error: h.state.lineError }));
        }
        throw new Error(`Unexpected table: ${table}`);
      },
      async rpc(fn: string, params: Record<string, unknown>) {
        h.state.rpcCalls.push({ fn, params });
        if (h.state.rpcError) return { data: null, error: h.state.rpcError };
        return { data: { order_id: "o1", item_id: "i1", outstanding_quantity: 1, owed_amount: 3.33, waived_amount: 0 }, error: null };
      },
    };
    next();
  },
  ownerOnly: (req: { userRole?: string }, res: { status: (n: number) => { json: (b: unknown) => void } }, next: () => void): void => {
    if (req.userRole !== "admin") {
      res.status(403).json({ error: "Forbidden: owner only" });
      return;
    }
    next();
  },
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: h.writeAudit }));

let server: Server;
let base: string;
beforeAll(async () => {
  const express = (await import("express")).default;
  const router = (await import("../../src/routes/admin/courier-units")).default;
  const app = express();
  app.use(express.json());
  app.use(router);
  await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => h.reset());

const post = (path: string, body: unknown) =>
  fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const ITEM = "00000000-0000-4000-8000-0000000000aa";

describe("GET /admin/courier-units", () => {
  it("gives the owner amounts and the order's customer and status", async () => {
    const res = await fetch(`${base}/admin/courier-units`);
    expect(res.status).toBe(200);
    expect((await res.json()).items).toEqual([{ order_id: "o1", item_id: "i1", outstanding_quantity: 2, owed_amount: 3.33,
      waived_amount: 0, customer_name: "Aysel", order_status: "cancelled" }]);
  });

  it("hides amounts from staff", async () => {
    h.state.role = "staff";
    const body = await (await fetch(`${base}/admin/courier-units`)).json();
    expect(body.items[0]).toMatchObject({ outstanding_quantity: 2, owed_amount: null, waived_amount: null });
  });

  it("answers an empty list without reading orders, and maps a database error", async () => {
    h.state.rows = [];
    expect((await (await fetch(`${base}/admin/courier-units`)).json()).items).toEqual([]);
    h.state.listError = { message: "boom" };
    expect((await fetch(`${base}/admin/courier-units`)).status).toBe(500);
  });
});

describe("POST /admin/orders/:id/courier-units/*", () => {
  it("lets staff receive units and passes the line, quantity and actor", async () => {
    h.state.role = "staff";
    const res = await post("/admin/orders/o1/courier-units/receive", { item_id: ITEM, quantity: 1 });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ outstanding_quantity: 1, owed_amount: null });
    expect(h.state.rpcCalls).toEqual([{ fn: "receive_courier_units", params: { p_item_id: ITEM, p_quantity: 1, p_actor_id: "actor-1" } }]);
    expect(h.writeAudit).toHaveBeenCalledOnce();
  });

  it("refuses a fraction, a missing line and a line of another order", async () => {
    expect((await post("/admin/orders/o1/courier-units/receive", { item_id: ITEM, quantity: 1.5 })).status).toBe(400);
    h.state.lineOnOrder = false;
    expect((await post("/admin/orders/o2/courier-units/receive", { item_id: ITEM, quantity: 1 })).status).toBe(404);
    h.state.lineError = { code: "22P02", message: "bad uuid" };
    expect((await post("/admin/orders/x/courier-units/receive", { item_id: ITEM, quantity: 1 })).status).toBe(400);
    h.state.lineError = { message: "boom" };
    expect((await post("/admin/orders/o1/courier-units/receive", { item_id: ITEM, quantity: 1 })).status).toBe(500);
    expect(h.state.rpcCalls).toHaveLength(0);
  });

  it("maps ST072 to 409 courier_units_exceeded", async () => {
    h.state.rpcError = { code: "ST072", message: "Only 1 unit(s)" };
    const res = await post("/admin/orders/o1/courier-units/receive", { item_id: ITEM, quantity: 5 });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "courier_units_exceeded", code: "ST072" });
  });

  it("keeps not-returned and waive for the owner", async () => {
    h.state.role = "staff";
    expect((await post("/admin/orders/o1/courier-units/not-returned", { item_id: ITEM, quantity: 1 })).status).toBe(403);
    expect((await post("/admin/orders/o1/courier-units/waive", { item_id: ITEM, note: "paid" })).status).toBe(403);
    expect(h.state.rpcCalls).toHaveLength(0);
  });

  it("lets the owner mark units not returned and waive with a trimmed note", async () => {
    const marked = await post("/admin/orders/o1/courier-units/not-returned", { item_id: ITEM, quantity: 1 });
    expect(marked.status).toBe(200);
    expect(await marked.json()).toMatchObject({ owed_amount: 3.33 });
    expect((await post("/admin/orders/o1/courier-units/not-returned", { item_id: ITEM, quantity: 0 })).status).toBe(400);
    expect((await post("/admin/orders/o1/courier-units/waive", { item_id: ITEM, note: "  Courier paid  " })).status).toBe(200);
    expect(h.state.rpcCalls.map((c) => c.fn)).toEqual(["mark_courier_units_not_returned", "waive_courier_owed"]);
    expect(h.state.rpcCalls[1].params).toEqual({ p_item_id: ITEM, p_note: "Courier paid", p_actor_id: "actor-1" });
  });

  it("refuses a blank waive note before the database", async () => {
    const res = await post("/admin/orders/o1/courier-units/waive", { item_id: ITEM, note: "   " });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "waive_note_required" });
    expect(h.state.rpcCalls).toHaveLength(0);
  });
});
