import { describe, it, expect, vi, beforeEach } from "vitest";
import { mapDbError } from "../../src/lib/db-error";

// #494: the owner or a seller carries an own-courier order. The database decides; these keep the routes' answers,
// audit and customer messages in line with it.

const mocks = vi.hoisted(() => ({
  rpcSpy: vi.fn(),
  fromSpy: vi.fn(),
  writeAuditSpy: vi.fn(),
  queueNotificationSpy: vi.fn(),
  setting: null as { value: string } | null,
}));

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireStaffOrAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireStaffOrAdmin")).requireStaffOrAdmin));
vi.mock("../../src/middlewares/requireStaffOrAdmin", () => ({
  requireStaffOrAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.user = { id: "seller-1" };
    req.admin = { rpc: mocks.rpcSpy, from: mocks.fromSpy, storeId: "store-1" };
    req.userRole = "staff";
    next();
  },
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));
vi.mock("../../src/lib/notifications", () => ({ queueNotification: mocks.queueNotificationSpy }));

import orderCarrierRouter from "../../src/routes/admin/order-carrier";

type Layer = {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (...a: unknown[]) => unknown }> };
};

async function call(method: string, path: string, params: Record<string, string>, body: unknown) {
  const layer = (orderCarrierRouter as unknown as { stack: Layer[] }).stack
    .find((l) => l.route?.path === path && l.route.methods[method]);
  if (!layer?.route) throw new Error(`Route not found: ${method} ${path}`);
  let status = 200;
  let json: unknown;
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { json = p; return this; },
  };
  const req = { headers: {}, params, query: {}, body, log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } };
  for (const h of layer.route.stack) {
    let advanced = false;
    await h.handle(req, res, (err?: unknown) => { if (err) throw err; advanced = true; });
    if (!advanced) break;
  }
  return { status, json: json as Record<string, unknown> };
}

const SELLER = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.setting = null;
  mocks.queueNotificationSpy.mockResolvedValue(undefined);
  mocks.fromSpy.mockImplementation((table: string) => ({
    select: () => ({
      eq: () => ({
        maybeSingle: async () => (table === "store_settings"
          ? { data: mocks.setting, error: null }
          : { data: { customer_phone: "+994501112233" }, error: null }),
      }),
    }),
  }));
});

describe("#494 self-delivery routes", () => {
  it("asks the database whether self-delivery is on (unset: on only with no courier)", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: true, error: null });
    expect((await call("get", "/admin/self-delivery", {}, undefined)).json).toEqual({ enabled: true });
    expect(mocks.rpcSpy).toHaveBeenCalledWith("self_delivery_enabled", { p_store_id: "store-1" });
    mocks.rpcSpy.mockResolvedValueOnce({ data: false, error: null });
    expect((await call("get", "/admin/self-delivery", {}, undefined)).json).toEqual({ enabled: false });
  });

  it("a seller takes the order themselves; the customer hears that it is ready", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({
      data: { old_status: "phone_verified", new_status: "ready_for_dispatch", old_carrier_id: null, carrier_role: "staff" },
      error: null,
    });
    const r = await call("post", "/admin/orders/:id/carrier", { id: "o1" }, { carrier_id: SELLER });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ old_status: "phone_verified", new_status: "ready_for_dispatch", carrier_id: SELLER, carrier_role: "staff" });
    expect(mocks.rpcSpy).toHaveBeenCalledWith("assign_order_carrier", { p_order: "o1", p_carrier: SELLER, p_actor: "seller-1" });
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(expect.objectContaining({ action: "assign_order_carrier" }));
    expect(mocks.queueNotificationSpy).toHaveBeenCalledTimes(1);
  });

  it("refuses a bad body and maps the database's refusals", async () => {
    expect((await call("post", "/admin/orders/:id/carrier", { id: "o1" }, { carrier_id: "x" })).status).toBe(400);
    mocks.rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "DL027", message: "DL027: off" } });
    const off = await call("post", "/admin/orders/:id/carrier", { id: "o1" }, { carrier_id: SELLER });
    expect(off.status).toBe(409);
    expect(off.json.error).toBe("self_delivery_off");
    expect(mapDbError({ code: "DL026", message: "" }).body.error).toBe("carried_by_service");
    expect(mapDbError({ code: "DL028", message: "" }).body.error).toBe("not_self_delivery");
  });

  it("hands over a self-delivered order with how the customer paid", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: [{ old_status: "shipped", new_status: "delivered" }], error: null });
    const r = await call("post", "/admin/orders/:id/self-delivered", { id: "o1" }, { method: "cash" });
    expect(r.status).toBe(200);
    expect(mocks.rpcSpy).toHaveBeenCalledWith("set_self_delivered", { p_order: "o1", p_method: "cash", p_actor: "seller-1" });
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(expect.objectContaining({ action: "update_order_status" }));
    expect((await call("post", "/admin/orders/:id/self-delivered", { id: "o1" }, { method: "cheque" })).status).toBe(400);
  });

  it("passes refused lines through, as on a courier's delivery", async () => {
    const item = "33333333-3333-4333-8333-333333333333";
    mocks.rpcSpy.mockResolvedValueOnce({ data: [{ old_status: "shipped", new_status: "delivered" }], error: null });
    await call("post", "/admin/orders/:id/self-delivered", { id: "o1" }, { method: "cash", refused_lines: [{ item_id: item, quantity: 1 }] });
    expect(mocks.rpcSpy).toHaveBeenCalledWith("set_self_delivered", {
      p_order: "o1", p_method: "cash", p_actor: "seller-1", p_refused: [{ item_id: item, quantity: 1 }],
    });
    mocks.rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "ST071", message: "bad lines" } });
    const bad = await call("post", "/admin/orders/:id/self-delivered", { id: "o1" }, { method: "cash", refused_lines: [{ item_id: item, quantity: 9 }] });
    expect(bad.status).toBe(400);
    expect(bad.json.error).toBe("invalid_refused_lines");
  });
});
