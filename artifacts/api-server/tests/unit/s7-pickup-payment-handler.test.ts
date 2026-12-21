import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

// S7 follow-up (#346): PATCH /admin/orders/:id/status with pickup_payment_method hands a pickup order over through
// set_pickup_order_delivered. The RPCs are mocked; the database rules are proved in pgTAP (s7_pickup_payments.test.sql).
const h = vi.hoisted(() => {
  const init = () => ({
    statusError: null as { code?: string; message?: string; details?: string } | null,
    calls: [] as unknown[][],
    pickupCalls: [] as unknown[][],
  });
  const state = init();
  return { state, reset: () => Object.assign(state, init()) };
});

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireStaffOrAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireStaffOrAdmin")).requireStaffOrAdmin));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void): void => {
    req.user = { id: "owner-1" };
    req.admin = {
      from: () => ({
        select: () => ({
          eq: () => ({
            single: async () => ({
              data: { id: "o1", customer_phone: null, status: "delivered", delivery_fee_azn: 5, total_azn: 35 },
              error: null,
            }),
          }),
        }),
      }),
    };
    next();
  },
}));
// S10: the status route takes sellers too (requireStaffOrAdmin); this suite signs in as the owner.
vi.mock("../../src/middlewares/requireStaffOrAdmin", async (orig) => ({
  ...(await orig<typeof import("../../src/middlewares/requireStaffOrAdmin")>()),
  requireStaffOrAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void): void => {
    req.user = { id: "owner-1" };
    req.userRole = "admin";
    req.admin = {
      from: () => ({
        select: () => ({
          eq: () => ({
            single: async () => ({
              data: { id: "o1", customer_phone: null, status: "delivered", delivery_fee_azn: 5, total_azn: 35 },
              error: null,
            }),
          }),
        }),
      }),
    };
    next();
  },
}));
vi.mock("../../src/lib/rpc", () => ({
  setOrderStatus: async (...args: unknown[]) => {
    h.state.calls.push(args.slice(1));
    return { data: { old_status: "shipped", new_status: "delivered", delivery_fee_azn: 5, total_azn: 35, restocked_count: 0 },
      error: null };
  },
  setPickupOrderDelivered: async (...args: unknown[]) => {
    h.state.pickupCalls.push(args.slice(1));
    if (h.state.statusError) return { data: null, error: h.state.statusError };
    return { data: { old_status: "shipped", new_status: "delivered", delivery_fee_azn: 0, total_azn: 35, restocked_count: 0 },
      error: null };
  },
}));
vi.mock("../../src/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("../../src/lib/notifications", () => ({ queueNotification: vi.fn(async () => undefined) }));

let server: Server;
let base: string;
beforeAll(async () => {
  const express = (await import("express")).default;
  const router = (await import("../../src/routes/admin/orders")).default;
  const app = express();
  app.use(express.json());
  app.use(router);
  await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => h.reset());

const patch = (body: unknown) =>
  fetch(`${base}/admin/orders/o1/status`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("PATCH /admin/orders/:id/status, S7 pickup payment", () => {
  it("hands a pickup order over with the payment method", async () => {
    expect((await patch({ status: "delivered", pickup_payment_method: "cash" })).status).toBe(200);
    expect((await patch({ status: "delivered", pickup_payment_method: "card" })).status).toBe(200);
    expect(h.state.pickupCalls).toEqual([["o1", "cash", "owner-1"], ["o1", "card", "owner-1"]]);
    expect(h.state.calls).toHaveLength(0);
  });

  it("refuses the method with another status, refused lines, a fee or an unknown method, before the database", async () => {
    const ITEM = "00000000-0000-4000-8000-0000000000aa";
    expect((await patch({ status: "shipped", pickup_payment_method: "cash" })).status).toBe(400);
    expect((await patch({ status: "delivered", pickup_payment_method: "cash", refused_lines: [{ item_id: ITEM, quantity: 1 }] })).status).toBe(400);
    expect((await patch({ status: "delivered", pickup_payment_method: "cash", delivery_fee_azn: 3 })).status).toBe(400);
    expect((await patch({ status: "delivered", pickup_payment_method: "transfer" })).status).toBe(400);
    expect(h.state.pickupCalls).toHaveLength(0);
  });

  it("answers ST146 and ST147 with 409", async () => {
    h.state.statusError = { code: "ST146", message: "Only a pickup order waiting at the shop" };
    let res = await patch({ status: "delivered", pickup_payment_method: "cash" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "invalid_pickup_handover", code: "ST146" });
    h.state.statusError = { code: "ST147", message: "Record how the customer paid" };
    res = await patch({ status: "delivered", pickup_payment_method: "cash" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "pickup_payment_required", code: "ST147" });
  });
});
