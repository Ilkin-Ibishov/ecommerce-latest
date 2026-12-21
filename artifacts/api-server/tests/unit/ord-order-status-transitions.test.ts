import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  ORDER_STATUSES,
  ORDER_STATUS_TRANSITIONS,
  getAllowedNextStatuses,
  isOrderStatusTransitionAllowed,
} from "../../src/lib/order-status";

const EXPECTED_STATUSES = [
  "pending", "phone_verified", "preparing", "ready_for_dispatch", "shipped", "delivery_failed", "delivered",
  "refused_at_delivery", "cancelled",
] as const;

const EXPECTED_TRANSITIONS = {
  pending: ["phone_verified", "cancelled"],
  phone_verified: ["preparing", "ready_for_dispatch", "cancelled"],
  preparing: ["ready_for_dispatch", "cancelled"],
  ready_for_dispatch: ["shipped", "delivered", "cancelled"],
  shipped: ["delivered", "refused_at_delivery", "delivery_failed", "cancelled"],
  delivery_failed: ["ready_for_dispatch", "cancelled"],
  delivered: [],
  refused_at_delivery: [],
  cancelled: [],
};

const mocks = vi.hoisted(() => ({
  rpcSpy: vi.fn(),
  fromSpy: vi.fn(),
  writeAuditSpy: vi.fn(),
  queueNotificationSpy: vi.fn(),
  role: "admin" as "admin" | "staff",
  permissions: undefined as Set<string> | undefined,
}));

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireStaffOrAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireStaffOrAdmin")).requireStaffOrAdmin));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: { user?: { id: string }; admin?: unknown }, _res: unknown, next: () => void) => {
    req.user = { id: "admin-user-1" };
    req.admin = { rpc: mocks.rpcSpy, from: mocks.fromSpy };
    next();
  },
}));

vi.mock("../../src/middlewares/requireStaffOrAdmin", () => ({
  requireStaffOrAdmin: (req: { user?: { id: string }; admin?: unknown; userRole?: string; permissions?: Set<string> }, _res: unknown, next: () => void) => {
    req.user = { id: "admin-user-1" };
    req.admin = { rpc: mocks.rpcSpy, from: mocks.fromSpy };
    req.userRole = mocks.role;
    if (mocks.permissions) req.permissions = mocks.permissions;
    next();
  },
}));

vi.mock("../../src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));
vi.mock("../../src/lib/notifications", () => ({ queueNotification: mocks.queueNotificationSpy }));

import ordersRouter from "../../src/routes/admin/orders";

interface MockLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ handle: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown }>;
  };
}

async function invokeStatusPatch(orderId: string, body: Record<string, unknown>) {
  const stack = (ordersRouter as unknown as { stack: MockLayer[] }).stack;
  const layer = stack.find((l) => l.route?.path === "/admin/orders/:id/status" && l.route.methods.patch);
  if (!layer?.route) throw new Error("Route not found: PATCH /admin/orders/:id/status");
  let statusCode = 200;
  let jsonBody: unknown = undefined;
  const res = {
    status(code: number) { statusCode = code; return this; },
    json(payload: unknown) { jsonBody = payload; return this; },
  };
  const req = { headers: {}, params: { id: orderId }, query: {}, body, log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } };
  for (const h of layer.route.stack) {
    let advanced = false;
    await h.handle(req, res, (err?: unknown) => { if (err) throw err; advanced = true; });
    if (!advanced) break;
  }
  return { status: statusCode, json: jsonBody as Record<string, unknown> };
}

describe("ORD-003: Order status transition map (API)", () => {
  it("matches canonical statuses and transitions", () => {
    expect(ORDER_STATUSES).toEqual(EXPECTED_STATUSES);
    expect(ORDER_STATUS_TRANSITIONS).toEqual(EXPECTED_TRANSITIONS);
  });

  it("enforces allowed transitions and rejects invalid jumps", () => {
    expect(getAllowedNextStatuses("pending")).toEqual(["phone_verified", "cancelled"]);
    expect(getAllowedNextStatuses("phone_verified")).toEqual(["ready_for_dispatch", "cancelled"]);
    expect(getAllowedNextStatuses("phone_verified", { preparingEnabled: true })).toEqual(["preparing", "ready_for_dispatch", "cancelled"]);
    expect(getAllowedNextStatuses("preparing")).toEqual(["ready_for_dispatch", "cancelled"]);
    expect(getAllowedNextStatuses("ready_for_dispatch")).toEqual(["shipped", "cancelled"]);
    expect(getAllowedNextStatuses("ready_for_dispatch", { isPickup: true })).toEqual(["delivered", "cancelled"]);
    expect(getAllowedNextStatuses("shipped")).toEqual(["delivered", "refused_at_delivery", "delivery_failed", "cancelled"]);
    expect(getAllowedNextStatuses("shipped", { isPickup: true })).toEqual(["delivered", "refused_at_delivery", "cancelled"]);
    expect(getAllowedNextStatuses("delivery_failed")).toEqual(["ready_for_dispatch", "cancelled"]);
    expect(getAllowedNextStatuses("delivered")).toEqual([]);
    expect(getAllowedNextStatuses("refused_at_delivery")).toEqual([]);
    expect(getAllowedNextStatuses("cancelled")).toEqual([]);
    for (const [from, to] of [["cancelled", "pending"], ["cancelled", "cancelled"], ["delivered", "cancelled"], ["refused_at_delivery", "cancelled"], ["pending", "shipped"], ["pending", "delivered"], ["ready_for_dispatch", "delivered"], ["delivery_failed", "shipped"], ["preparing", "shipped"]]) {
      expect(isOrderStatusTransitionAllowed(from, to)).toBe(false);
    }
  });
});

describe("ORD-002 / ORD-003 / API-004: PATCH /admin/orders/:id/status", () => {
  beforeEach(() => {
    mocks.permissions = undefined;
    vi.clearAllMocks();
    mocks.role = "admin";
    mocks.queueNotificationSpy.mockResolvedValue(undefined);
    mocks.fromSpy.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: { id: "ord-1", customer_phone: "+994501112233", status: "cancelled", delivery_fee_azn: 5, total_azn: 45 },
            error: null,
          }),
          maybeSingle: async () => ({ data: { id: "ord-1", status: "pending" }, error: null }),
        }),
      }),
    });
  });

  it("returns 409 on disallowed transitions (ST052) without writing audit", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({
      data: null,
      error: { code: "ST052", message: "Invalid order status transition from cancelled to pending" },
    });
    const res = await invokeStatusPatch("ord-1", { status: "pending" });
    expect(res.status).toBe(409);
    expect(res.json.error).toBe("invalid_status_transition");
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("returns 409 when delivery fee is missing before dispatch (ST053)", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "ST053", message: "Delivery fee must be set" } });
    const res = await invokeStatusPatch("ord-1", { status: "ready_for_dispatch" });
    expect(res.status).toBe(409);
    expect(res.json.error).toBe("delivery_fee_required");
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("returns 400 on malformed UUID (22P02) and 500 when RPC fails", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "22P02", message: "invalid uuid" } });
    const badId = await invokeStatusPatch("bad-id", { status: "cancelled", cancel_reason: "Duplicate" });
    expect(badId.status).toBe(400);
    expect(badId.json.error).toBe("invalid_order_id");

    mocks.rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "XX000", message: "Restock failed" } });
    const fail = await invokeStatusPatch("ord-1", { status: "cancelled", cancel_reason: "Duplicate" });
    expect(fail.status).toBe(500);
    expect(fail.json.success).toBeUndefined();
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("pre-validates status transition before committing delivery_fee_azn when both are provided", async () => {
    const res = await invokeStatusPatch("ord-1", {
      delivery_fee_azn: "5.00",
      status: "delivered",
    });
    expect(res.status).toBe(409);
    expect(res.json.error).toBe("invalid_status_transition");
    expect(mocks.rpcSpy).not.toHaveBeenCalled();
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("passes actor id and reason to cancel_order and logs cancel_restock + update_order_status audit on restock", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({
      data: [{ old_status: "pending", new_status: "cancelled", delivery_fee_azn: 5, total_azn: 45, restocked_count: 2 }],
      error: null,
    });
    const res = await invokeStatusPatch("ord-1", { status: "cancelled", cancel_reason: "Duplicate" });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ success: true, delivery_fee: 5, total: 45 });
    expect(mocks.rpcSpy).toHaveBeenCalledWith("cancel_order", {
      p_order: "ord-1",
      p_actor: "admin-user-1",
      p_reason: "Duplicate",
    });
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(
      expect.objectContaining({ action: "cancel_restock", actorId: "admin-user-1", entityId: "ord-1" }),
    );
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(
      expect.objectContaining({ action: "update_order_status", actorId: "admin-user-1", entityId: "ord-1" }),
    );
  });

  it("#493: a failed delivery attempt is not a bare status change (its reason comes with #496)", async () => {
    const res = await invokeStatusPatch("ord-1", { status: "delivery_failed" });
    expect(res.status).toBe(409);
    expect(res.json.error).toBe("invalid_status_transition");
    expect(mocks.rpcSpy).not.toHaveBeenCalled();
  });

  it("S10: a seller may move an order along but may not cancel it or type a fee", async () => {
    mocks.role = "staff";
    const cancel = await invokeStatusPatch("ord-1", { status: "cancelled" });
    expect(cancel.status).toBe(403);
    expect(cancel.json.error).toBe("missing_permission");
    const fee = await invokeStatusPatch("ord-1", { status: "ready_for_dispatch", delivery_fee_azn: "5.00" });
    expect(fee.status).toBe(403);
    expect(fee.json.error).toBe("missing_permission");
    expect(mocks.rpcSpy).not.toHaveBeenCalled();
  });

  it("#538 §4.3: orders.cancel lifts the status rule and orders.delivery_fee the fee rule, each on its own", async () => {
    mocks.role = "staff";
    // Past the permission check the order RPCs answer an error; only "not 403" matters here.
    mocks.rpcSpy.mockResolvedValue({ data: null, error: { code: "P0001", message: "stop here" } });
    mocks.fromSpy.mockImplementation(() => { throw new Error("stop here"); });
    const notRefused = async (body: Record<string, unknown>) => {
      try {
        return (await invokeStatusPatch("ord-1", body)).status !== 403;
      } catch {
        return true; // got past the permission check into the mocked database
      }
    };
    mocks.permissions = new Set(["orders.view", "orders.manage", "orders.delivery_fee"]);
    expect((await invokeStatusPatch("ord-1", { status: "cancelled", cancel_reason: "x" })).json.error).toBe("missing_permission");
    expect(await notRefused({ status: "ready_for_dispatch", delivery_fee_azn: "5.00" })).toBe(true);
    mocks.permissions = new Set(["orders.view", "orders.manage", "orders.cancel"]);
    expect(await notRefused({ status: "cancelled", cancel_reason: "x" })).toBe(true);
    expect((await invokeStatusPatch("ord-1", { status: "ready_for_dispatch", delivery_fee_azn: "5.00" })).json.error).toBe("missing_permission");
    mocks.permissions = undefined;
  });
});

describe("#497: cancel with a reason, on the way too", () => {
  beforeEach(() => {
    mocks.permissions = undefined;
    vi.clearAllMocks();
    mocks.role = "admin";
    mocks.queueNotificationSpy.mockResolvedValue(undefined);
    mocks.fromSpy.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: async () => ({ data: { id: "ord-1", customer_phone: "+994501112233", status: "cancelled" }, error: null }),
          maybeSingle: async () => ({ data: { id: "ord-1", status: "shipped" }, error: null }),
        }),
      }),
    });
  });

  it("sends a cancel with its reason to cancel_order and audits the reason", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({
      data: [{ old_status: "shipped", new_status: "cancelled", delivery_fee_azn: 5, total_azn: 15, restocked_count: 0 }],
      error: null,
    });
    const res = await invokeStatusPatch("ord-1", { status: "cancelled", cancel_reason: "  Customer refused on the phone " });
    expect(res.status).toBe(200);
    expect(mocks.rpcSpy).toHaveBeenCalledWith("cancel_order", {
      p_order: "ord-1", p_actor: "admin-user-1", p_reason: "Customer refused on the phone",
    });
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(expect.objectContaining({
      action: "update_order_status",
      details: expect.objectContaining({ cancel_reason: "Customer refused on the phone" }),
    }));
  });

  it("asks for a reason with every cancel before the database", async () => {
    const none = await invokeStatusPatch("ord-1", { status: "cancelled" });
    expect(none.status).toBe(400);
    expect(none.json.error).toBe("cancel_reason_required");
    const blank = await invokeStatusPatch("ord-1", { status: "cancelled", cancel_reason: "   " });
    expect(blank.status).toBe(400);
    expect(mocks.rpcSpy).not.toHaveBeenCalled();
  });

  it("explains an order placed before stock steps, which is refused at the door instead", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "DL045", message: "refused at the door" } });
    const res = await invokeStatusPatch("ord-1", { status: "cancelled", cancel_reason: "On the phone" });
    expect(res.status).toBe(409);
    expect(res.json.error).toBe("legacy_cancel_on_the_way");
  });

  it("takes a reason only with a cancel, and keeps the cancel the owner's", async () => {
    expect((await invokeStatusPatch("ord-1", { status: "delivered", cancel_reason: "x" })).status).toBe(400);
    expect((await invokeStatusPatch("ord-1", { status: "cancelled", cancel_reason: "x".repeat(501) })).status).toBe(400);
    mocks.role = "staff";
    const seller = await invokeStatusPatch("ord-1", { status: "cancelled", cancel_reason: "x" });
    expect(seller.status).toBe(403);
    expect(mocks.rpcSpy).not.toHaveBeenCalled();
  });
});
