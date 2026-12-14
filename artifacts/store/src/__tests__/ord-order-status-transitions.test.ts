import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  ORDER_STATUSES as API_ORDER_STATUSES,
  ORDER_STATUS_TRANSITIONS as API_TRANSITIONS,
  getAllowedNextStatuses as apiAllowedNext,
  isOrderStatusTransitionAllowed as apiTransitionAllowed,
} from "../../../api-server/src/lib/order-status";
import {
  ORDER_STATUSES as STORE_ORDER_STATUSES,
  ORDER_STATUS_TRANSITIONS as STORE_TRANSITIONS,
  getAllowedNextStatuses as storeAllowedNext,
  isOrderStatusTransitionAllowed as storeTransitionAllowed,
} from "@/lib/order-status";

const mocks = vi.hoisted(() => ({
  rpcSpy: vi.fn(),
  fromSpy: vi.fn(),
  writeAuditSpy: vi.fn(),
  queueNotificationSpy: vi.fn(),
  role: "admin" as "admin" | "staff",
}));

vi.mock("../../../api-server/src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: { user?: { id: string }; admin?: unknown }, _res: unknown, next: () => void) => {
    req.user = { id: "admin-user-1" };
    req.admin = { rpc: mocks.rpcSpy, from: mocks.fromSpy };
    next();
  },
}));

// S10: the status route takes sellers too (requireStaffOrAdmin); the owner-only parts are checked inside the handler.
vi.mock("../../../api-server/src/middlewares/requireStaffOrAdmin", () => ({
  requireStaffOrAdmin: (req: { user?: { id: string }; admin?: unknown; userRole?: string }, _res: unknown, next: () => void) => {
    req.user = { id: "admin-user-1" };
    req.admin = { rpc: mocks.rpcSpy, from: mocks.fromSpy };
    req.userRole = mocks.role;
    next();
  },
}));

vi.mock("../../../api-server/src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));
vi.mock("../../../api-server/src/lib/notifications", () => ({ queueNotification: mocks.queueNotificationSpy }));

import ordersRouter from "../../../api-server/src/routes/admin/orders";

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
  const req = {
    headers: {},
    params: { id: orderId },
    query: {},
    body,
    log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
  };
  for (const h of layer.route.stack) {
    let advanced = false;
    await h.handle(req, res, (err?: unknown) => { if (err) throw err; advanced = true; });
    if (!advanced) break;
  }
  return { status: statusCode, json: jsonBody as Record<string, unknown> };
}

describe("ORD-003: Order status transition map", () => {
  it("keeps API and store transition maps identical", () => {
    expect(API_ORDER_STATUSES).toEqual(STORE_ORDER_STATUSES);
    expect(API_TRANSITIONS).toEqual(STORE_TRANSITIONS);
  });

  it("enforces allowed linear transitions and pre-shipment cancellation", () => {
    expect(apiAllowedNext("pending")).toEqual(["phone_verified", "cancelled"]);
    expect(apiAllowedNext("phone_verified")).toEqual(["courier_assigned", "cancelled"]);
    expect(apiAllowedNext("courier_assigned")).toEqual(["shipped", "cancelled"]);
    expect(apiAllowedNext("shipped")).toEqual(["delivered", "refused_at_delivery"]);
    expect(apiAllowedNext("delivered")).toEqual([]);
    expect(apiAllowedNext("refused_at_delivery")).toEqual([]);
    expect(apiAllowedNext("cancelled")).toEqual([]);
    expect(storeAllowedNext("cancelled")).toEqual([]);
    expect(storeTransitionAllowed("shipped", "refused_at_delivery")).toBe(true);
  });

  it("rejects reopening cancelled orders, cancelling delivered/shipped orders, and skipping steps", () => {
    expect(apiTransitionAllowed("cancelled", "pending")).toBe(false);
    expect(apiTransitionAllowed("cancelled", "cancelled")).toBe(false);
    expect(apiTransitionAllowed("delivered", "cancelled")).toBe(false);
    expect(apiTransitionAllowed("shipped", "cancelled")).toBe(false);
    expect(apiTransitionAllowed("refused_at_delivery", "cancelled")).toBe(false);
    expect(apiTransitionAllowed("pending", "shipped")).toBe(false);
    expect(apiTransitionAllowed("pending", "delivered")).toBe(false);
  });
});

describe("ORD-002 / ORD-003 / API-004: PATCH /admin/orders/:id/status", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.role = "admin";
    mocks.queueNotificationSpy.mockResolvedValue(undefined);
    mocks.fromSpy.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: {
              id: "ord-1",
              customer_phone: "+994501112233",
              status: "cancelled",
              delivery_fee_azn: 5,
              total_azn: 45,
            },
            error: null,
          }),
          maybeSingle: async () => ({
            data: { id: "ord-1", status: "pending" },
            error: null,
          }),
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
    const res = await invokeStatusPatch("ord-1", { status: "courier_assigned" });
    expect(res.status).toBe(409);
    expect(res.json.error).toBe("delivery_fee_required");
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

  it("returns 400 on malformed UUID (22P02) and 500 when RPC fails", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "22P02", message: "invalid uuid" } });
    const badId = await invokeStatusPatch("bad-id", { status: "cancelled" });
    expect(badId.status).toBe(400);
    expect(badId.json.error).toBe("invalid_order_id");

    mocks.rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "XX000", message: "Restock failed" } });
    const fail = await invokeStatusPatch("ord-1", { status: "cancelled" });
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

  it("passes actor id to set_order_status and logs cancel_restock + update_order_status audit on restock", async () => {
    mocks.rpcSpy.mockResolvedValueOnce({
      data: [{ old_status: "pending", new_status: "cancelled", delivery_fee_azn: 5, total_azn: 45, restocked_count: 2 }],
      error: null,
    });
    const res = await invokeStatusPatch("ord-1", { status: "cancelled" });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ success: true, delivery_fee: 5, total: 45 });
    expect(mocks.rpcSpy).toHaveBeenCalledWith("set_order_status", {
      p_order: "ord-1",
      p_status: "cancelled",
      p_actor: "admin-user-1",
    });
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(
      expect.objectContaining({ action: "cancel_restock", actorId: "admin-user-1", entityId: "ord-1" }),
    );
    expect(mocks.writeAuditSpy).toHaveBeenCalledWith(
      expect.objectContaining({ action: "update_order_status", actorId: "admin-user-1", entityId: "ord-1" }),
    );
  });

  it("S10: a seller may move an order along but may not cancel it or type a fee", async () => {
    mocks.role = "staff";
    const cancel = await invokeStatusPatch("ord-1", { status: "cancelled" });
    expect(cancel.status).toBe(403);
    expect(cancel.json.error).toBe("owner_only");
    const fee = await invokeStatusPatch("ord-1", { status: "courier_assigned", delivery_fee_azn: "5.00" });
    expect(fee.status).toBe(403);
    expect(mocks.rpcSpy).not.toHaveBeenCalled();
  });
});
