import { describe, it, expect, vi, beforeEach } from "vitest";
import { mapDbError } from "../../src/lib/db-error";

// #498: a courier's orders move to someone else in one step. The database checks each move and writes it on the order;
// these keep the route's arguments and answers in line with it.

const mocks = vi.hoisted(() => ({
  rpcSpy: vi.fn(),
  rows: [] as unknown[],
  error: null as unknown,
}));

function chain() {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order"]) c[m] = () => c;
  c.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: mocks.rows, error: mocks.error }).then(ok);
  return c;
}

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireStaffOrAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireStaffOrAdmin")).requireStaffOrAdmin));
vi.mock("../../src/middlewares/requireStaffOrAdmin", () => ({
  requireStaffOrAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.user = { id: "seller-1" };
    req.admin = { rpc: mocks.rpcSpy, from: () => chain() };
    next();
  },
}));

import router from "../../src/routes/admin/courier-reassign";

type Layer = {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (...a: unknown[]) => unknown }> };
};

async function call(method: string, path: string, params: Record<string, string>, body: unknown) {
  const layer = (router as unknown as { stack: Layer[] }).stack.find((l) => l.route?.path === path && l.route?.methods[method]);
  if (!layer?.route) throw new Error(`Route not found: ${method} ${path}`);
  let status = 200;
  let json: unknown;
  const res = { status(c: number) { status = c; return this; }, json(p: unknown) { json = p; return this; } };
  const req = { headers: {}, params, query: {}, body, log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } };
  for (const h of layer.route.stack) {
    let advanced = false;
    await h.handle(req, res, (err?: unknown) => { if (err) throw err; advanced = true; });
    if (!advanced) break;
  }
  return { status, json: json as Record<string, unknown> };
}

const TO = "00000000-0000-4000-8000-000000000005";
const ORDER = "00000000-0000-4000-8000-0000000000c1";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.rows = [];
  mocks.error = null;
});

describe("#498 move a courier's orders", () => {
  it("moves every ready order when no list is sent", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: { moved: 2, order_ids: ["a", "b"] }, error: null });
    const r = await call("post", "/admin/couriers/:id/reassign", { id: "c4" }, { to_user_id: TO });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ moved: 2, order_ids: ["a", "b"] });
    expect(mocks.rpcSpy).toHaveBeenCalledWith("reassign_courier_orders", { p_from: "c4", p_to: TO, p_actor: "seller-1" });
  });

  it("passes the list and the reason for an order on its way", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: { moved: 1, order_ids: [ORDER] }, error: null });
    await call("post", "/admin/couriers/:id/reassign", { id: "c4" }, { to_user_id: TO, order_ids: [ORDER], reason: " ill " });
    expect(mocks.rpcSpy).toHaveBeenCalledWith("reassign_courier_orders", {
      p_from: "c4", p_to: TO, p_actor: "seller-1", p_orders: [ORDER], p_reason: "ill",
    });
  });

  it("refuses a body without someone to take the orders, and says why the database refused", async () => {
    expect((await call("post", "/admin/couriers/:id/reassign", { id: "c4" }, {})).status).toBe(400);
    expect(mocks.rpcSpy).not.toHaveBeenCalled();
    mocks.rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "DL046", message: "not movable" } });
    const r = await call("post", "/admin/couriers/:id/reassign", { id: "c4" }, { to_user_id: TO });
    expect(r.status).toBe(409);
    expect(r.json.error).toBe("not_movable");
    expect(mapDbError({ code: "DL044", message: "" }).status).toBe(403);
    expect(mapDbError({ code: "DL047", message: "" }).body.error).toBe("reassign_reason_required");
    expect((await call("post", "/admin/couriers/:id/reassign", { id: "c4" }, { to_user_id: TO, order_ids: [] })).status).toBe(400);
  });

  it("lists the person's ready and shipped orders with numbers as numbers", async () => {
    mocks.rows = [{ id: ORDER, status: "ready_for_dispatch", customer_name: "A", city: null, delivery_address: "B", total_azn: "15.00", created_at: "t" }];
    const r = await call("get", "/admin/couriers/:id/orders", { id: "c4" }, undefined);
    expect(r.json).toEqual([{ id: ORDER, status: "ready_for_dispatch", customer_name: "A", city: null, delivery_address: "B", total_azn: 15, created_at: "t" }]);
  });
});
