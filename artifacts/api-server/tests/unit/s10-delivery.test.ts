import { describe, it, expect, vi, beforeEach } from "vitest";
import { methodDeliveryFee, methodFreeRemaining } from "@workspace/order-pricing";
import { chooseDelivery, type DeliveryMethodRow } from "../../src/services/delivery-methods";
import { mapDbError } from "../../src/lib/db-error";

// S10 (docs/archive/tasks/s10-delivery.md): the fee rule, the checks before an order is placed, the error map and the
// courier and assignment routes. The database stays the authority; these keep the API's answers in line with it.

const mocks = vi.hoisted(() => ({
  rpcSpy: vi.fn(),
  fromSpy: vi.fn(),
  writeAuditSpy: vi.fn(),
  queueNotificationSpy: vi.fn(),
  attach: (role: string) => (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.user = { id: role === "courier" ? "courier-1" : "seller-1" };
    req.admin = { rpc: mocks.rpcSpy, from: mocks.fromSpy };
    req.userRole = role;
    next();
  },
}));

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireStaffOrAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireStaffOrAdmin")).requireStaffOrAdmin));
vi.mock("../../src/middlewares/requireCourier", () => ({ requireCourier: mocks.attach("courier") }));
vi.mock("../../src/middlewares/requireStaffOrAdmin", () => ({ requireStaffOrAdmin: mocks.attach("staff") }));
vi.mock("../../src/middlewares/platformStatus", () => ({
  platformStatus: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));
vi.mock("../../src/lib/notifications", () => ({ queueNotification: mocks.queueNotificationSpy }));

import courierRouter from "../../src/routes/courier";
import orderCourierRouter from "../../src/routes/admin/order-courier";

type Layer = {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (...a: unknown[]) => unknown }> };
};

async function call(router: unknown, method: string, path: string, params: Record<string, string>, body: unknown) {
  const layer = (router as { stack: Layer[] }).stack.find((l) => l.route?.path === path && l.route.methods[method]);
  if (!layer?.route) throw new Error(`Route not found: ${method} ${path}`);
  let status = 200;
  let json: unknown;
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { json = p; return this; },
    setHeader() { return this; },
  };
  const req = { headers: {}, params, query: {}, body, log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } };
  for (const h of layer.route.stack) {
    let advanced = false;
    await h.handle(req, res, (err?: unknown) => { if (err) throw err; advanced = true; });
    if (!advanced) break;
  }
  return { status, json: json as Record<string, unknown> };
}

const method = (over: Partial<DeliveryMethodRow> = {}): DeliveryMethodRow => ({
  id: "m1",
  name: "Kuryer",
  price: 5,
  free_over: 100,
  eta_min_days: 1,
  eta_max_days: 2,
  reach_all: false,
  is_pickup: false,
  kind: "own_courier",
  default_carrier_name: null,
  is_active: true,
  position: 0,
  cities: ["Bakı"],
  ...over,
});

describe("S10 fee rule (methodDeliveryFee)", () => {
  it("charges the price below the free-over amount and nothing at or above it", () => {
    expect(methodDeliveryFee({ price: 5, free_over: 100 }, 99.99)).toBe(5);
    expect(methodDeliveryFee({ price: 5, free_over: 100 }, 100)).toBe(0);
    expect(methodDeliveryFee({ price: 5, free_over: null }, 1000)).toBe(5);
    expect(methodDeliveryFee({ price: 0, free_over: null }, 1)).toBe(0);
  });

  it("says how much more the goods need, or null", () => {
    expect(methodFreeRemaining({ price: 5, free_over: 100 }, 60)).toBe(40);
    expect(methodFreeRemaining({ price: 5, free_over: 100 }, 100)).toBeNull();
    expect(methodFreeRemaining({ price: 0, free_over: 100 }, 10)).toBeNull();
    expect(methodFreeRemaining({ price: 5, free_over: null }, 10)).toBeNull();
  });
});

describe("S10 chooseDelivery", () => {
  it("keeps the old fee rule for a store with no methods", () => {
    expect(chooseDelivery([], null, null, 50)).toEqual({ kind: "legacy" });
  });

  it("refuses orders when every method is switched off (DL005)", () => {
    const r = chooseDelivery([method({ is_active: false })], "Bakı", "m1", 50);
    expect(r).toMatchObject({ kind: "refused", status: 409, body: { code: "DL005" } });
  });

  it("asks for a city and a method once the store has methods", () => {
    expect(chooseDelivery([method()], null, "m1", 50)).toMatchObject({ kind: "refused", status: 400, body: { error: "delivery_required" } });
    expect(chooseDelivery([method()], "Bakı", null, 50)).toMatchObject({ kind: "refused", status: 400 });
  });

  it("refuses an unknown or switched-off method (DL002) and a city it does not reach (DL003)", () => {
    expect(chooseDelivery([method()], "Bakı", "nope", 50)).toMatchObject({ body: { code: "DL002" } });
    expect(chooseDelivery([method(), method({ id: "m2", is_active: false })], "Bakı", "m2", 50)).toMatchObject({ body: { code: "DL002" } });
    expect(chooseDelivery([method()], "Gəncə", "m1", 50)).toMatchObject({ body: { code: "DL003" } });
  });

  it("answers the fee for a method that reaches the city", () => {
    expect(chooseDelivery([method()], "Bakı", "m1", 50)).toMatchObject({ kind: "ok", fee: 5, city: "Bakı" });
    expect(chooseDelivery([method()], "Bakı", "m1", 150)).toMatchObject({ kind: "ok", fee: 0 });
    expect(chooseDelivery([method({ reach_all: true, cities: [] })], "Gəncə", "m1", 50)).toMatchObject({ kind: "ok" });
  });
});

describe("S10 error codes", () => {
  it.each([
    ["DL001", 400, "unknown_city"],
    ["DL004", 409, "total_changed"],
    ["DL010", 409, "fee_from_delivery_method"],
    ["DL020", 400, "not_a_courier"],
    ["DL021", 409, "pickup_no_courier"],
    ["DL023", 409, "courier_required"],
    ["DL030", 403, "not_your_delivery"],
    ["DL041", 409, "delivery_methods_exist"],
  ])("maps %s to %i %s", (code, status, error) => {
    const m = mapDbError({ code, message: `${code}: refused` });
    expect(m.status).toBe(status);
    expect(m.body.error).toBe(error);
  });
});

describe("S10 courier and assignment routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.queueNotificationSpy.mockResolvedValue(undefined);
    mocks.fromSpy.mockReturnValue({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { customer_phone: "+994501112233" } }) }) }),
    });
  });

  it("a courier's status change goes to the database with their own id", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: [{ old_status: "ready_for_dispatch", new_status: "shipped" }], error: null });
    const r = await call(courierRouter, "post", "/courier/orders/:id/status", { id: "o1" }, { status: "shipped" });
    expect(r.status).toBe(200);
    expect(mocks.rpcSpy).toHaveBeenCalledWith("courier_set_order_status", expect.objectContaining({ p_order: "o1", p_courier: "courier-1", p_status: "shipped" }));
    expect(mocks.queueNotificationSpy).toHaveBeenCalled();
  });

  it("refuses refused lines on anything but delivered, and another courier's order", async () => {
    const bad = await call(courierRouter, "post", "/courier/orders/:id/status", { id: "o1" }, { status: "shipped", refused_lines: [] });
    expect(bad.status).toBe(400);
    expect(mocks.rpcSpy).not.toHaveBeenCalled();
    mocks.rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "DL030", message: "DL030: not yours" } });
    const other = await call(courierRouter, "post", "/courier/orders/:id/status", { id: "o2" }, { status: "shipped" });
    expect(other.status).toBe(403);
    expect(other.json.error).toBe("not_your_delivery");
  });

  it("a seller assigns a courier; the customer hears only when the order moves on", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: { old_status: "phone_verified", new_status: "ready_for_dispatch", old_courier_id: null }, error: null });
    const id = "11111111-1111-4111-8111-111111111111";
    const r = await call(orderCourierRouter, "post", "/admin/orders/:id/courier", { id: "o1" }, { courier_id: id });
    expect(r.status).toBe(200);
    expect(mocks.rpcSpy).toHaveBeenCalledWith("assign_order_courier", { p_order: "o1", p_courier: id, p_actor: "seller-1" });
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(expect.objectContaining({ action: "assign_order_courier" }));
    expect(mocks.queueNotificationSpy).toHaveBeenCalledTimes(1);

    mocks.rpcSpy.mockResolvedValueOnce({ data: { old_status: "ready_for_dispatch", new_status: "ready_for_dispatch", old_courier_id: id }, error: null });
    await call(orderCourierRouter, "post", "/admin/orders/:id/courier", { id: "o1" }, { courier_id: id });
    expect(mocks.queueNotificationSpy).toHaveBeenCalledTimes(1);
  });

  it("maps a pickup order or a non-courier to the database's refusal", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "DL021", message: "DL021: pickup" } });
    const r = await call(orderCourierRouter, "post", "/admin/orders/:id/courier", { id: "o1" }, { courier_id: "11111111-1111-4111-8111-111111111111" });
    expect(r.status).toBe(409);
    expect(r.json.error).toBe("pickup_no_courier");
  });
});
