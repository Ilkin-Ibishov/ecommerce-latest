import { describe, it, expect, vi, beforeEach } from "vitest";
import { mapDbError } from "../../src/lib/db-error";

// #495: a Bolt, Wolt or post order is handed to the service. The database checks the service, tracking and payment;
// these keep the route's answers, audit and customer message in line with it, and the margin report's service cost.

const mocks = vi.hoisted(() => ({
  rpcSpy: vi.fn(),
  writeAuditSpy: vi.fn(),
  queueNotificationSpy: vi.fn(),
}));

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireStaffOrAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireStaffOrAdmin")).requireStaffOrAdmin));
vi.mock("../../src/middlewares/requireStaffOrAdmin", () => ({
  requireStaffOrAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.user = { id: "seller-1" };
    req.admin = {
      rpc: mocks.rpcSpy,
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { customer_phone: "+994501112233" }, error: null }) }) }) }),
    };
    next();
  },
}));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../src/lib/store-db", () => ({ storeDb: () => ({ rpc: mocks.rpcSpy }) }));
vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));
vi.mock("../../src/lib/notifications", () => ({ queueNotification: mocks.queueNotificationSpy }));

import handoffRouter from "../../src/routes/admin/order-handoff";
import marginsRouter from "../../src/routes/admin/margins";

type Layer = {
  route?: { path: string | string[]; methods: Record<string, boolean>; stack: Array<{ handle: (...a: unknown[]) => unknown }> };
};

async function call(router: unknown, method: string, path: string, params: Record<string, string>, body: unknown,
  query: Record<string, string> = {}) {
  const layer = (router as { stack: Layer[] }).stack.find((l) => {
    const p = l.route?.path;
    return (Array.isArray(p) ? p.includes(path) : p === path) && l.route?.methods[method];
  });
  if (!layer?.route) throw new Error(`Route not found: ${method} ${path}`);
  let status = 200;
  let json: unknown;
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { json = p; return this; },
  };
  const req = { headers: {}, params, query, body, log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } };
  for (const h of layer.route.stack) {
    let advanced = false;
    await h.handle(req, res, (err?: unknown) => { if (err) throw err; advanced = true; });
    if (!advanced) break;
  }
  return { status, json: json as Record<string, unknown> };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.queueNotificationSpy.mockResolvedValue(undefined);
});

describe("#495 hand-over to a service", () => {
  it("hands a post order over with its tracking number and cost; the customer hears it is on the way", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: [{ old_status: "ready_for_dispatch", new_status: "shipped" }], error: null });
    const r = await call(handoffRouter, "post", "/admin/orders/:id/handoff", { id: "o1" },
      { carrier_name: "Azərpoçt", tracking_ref: "RR1AZ", carrier_cost_azn: 3 });
    expect(r.status).toBe(200);
    expect(mocks.rpcSpy).toHaveBeenCalledWith("hand_order_to_carrier", {
      p_order: "o1", p_actor: "seller-1", p_carrier_name: "Azərpoçt", p_tracking_ref: "RR1AZ", p_cost: 3,
    });
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(expect.objectContaining({ action: "update_order_status" }));
    expect(mocks.queueNotificationSpy).toHaveBeenCalledWith(expect.objectContaining({
      payload: expect.objectContaining({ status: "shipped" }),
    }));
  });

  it("leaves out what the seller did not fill in, so the method's default service is used", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: [{ old_status: "ready_for_dispatch", new_status: "shipped" }], error: null });
    await call(handoffRouter, "post", "/admin/orders/:id/handoff", { id: "o1" }, {});
    expect(mocks.rpcSpy).toHaveBeenCalledWith("hand_order_to_carrier", { p_order: "o1", p_actor: "seller-1" });
  });

  it("refuses a bad body and maps the database's refusals", async () => {
    expect((await call(handoffRouter, "post", "/admin/orders/:id/handoff", { id: "o1" }, { carrier_cost_azn: -1 })).status).toBe(400);
    mocks.rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "DL029", message: "DL029: unpaid" } });
    const unpaid = await call(handoffRouter, "post", "/admin/orders/:id/handoff", { id: "o1" }, {});
    expect(unpaid.status).toBe(409);
    expect(unpaid.json.error).toBe("service_unpaid");
    mocks.rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "ST050", message: "missing" } });
    expect((await call(handoffRouter, "post", "/admin/orders/:id/handoff", { id: "o1" }, {})).status).toBe(404);
    expect(mapDbError({ code: "DL024", message: "" }).body.error).toBe("carrier_name_required");
    expect(mapDbError({ code: "DL025", message: "" }).body.error).toBe("tracking_required");
    expect(mapDbError({ code: "DL031", message: "" }).body.error).toBe("not_service_order");
  });
});

describe("#495 margin report", () => {
  it("adds what the shop paid delivery services in the period", async () => {
    mocks.rpcSpy.mockImplementation(async (name: string) =>
      name === "delivery_service_cost" ? { data: 7.5, error: null } : { data: [], error: null });
    const r = await call(marginsRouter, "get", "/admin/margins", {}, undefined, { startDate: "2026-12-01", endDate: "2026-12-19" });
    expect(r.status).toBe(200);
    expect(r.json.total_delivery_service_cost).toBe(7.5);
  });

  it("still answers when the service cost cannot be read, and says so with null", async () => {
    mocks.rpcSpy.mockImplementation(async (name: string) =>
      name === "delivery_service_cost" ? { data: null, error: { code: "XX000", message: "down" } } : { data: [], error: null });
    const r = await call(marginsRouter, "get", "/admin/margins", {}, undefined, { startDate: "2026-12-01", endDate: "2026-12-19" });
    expect(r.status).toBe(200);
    expect(r.json.total_delivery_service_cost).toBeNull();
  });

  it("leaves the store-wide service cost out of a report narrowed to one category", async () => {
    mocks.rpcSpy.mockImplementation(async (name: string) =>
      name === "delivery_service_cost" ? { data: 7.5, error: null } : { data: [], error: null });
    const r = await call(marginsRouter, "get", "/admin/margins", {}, undefined,
      { startDate: "2026-12-01", endDate: "2026-12-19", categoryId: "cat-1" });
    expect(r.status).toBe(200);
    expect("total_delivery_service_cost" in r.json).toBe(false);
    expect(mocks.rpcSpy).not.toHaveBeenCalledWith("delivery_service_cost", expect.anything());
  });
});
