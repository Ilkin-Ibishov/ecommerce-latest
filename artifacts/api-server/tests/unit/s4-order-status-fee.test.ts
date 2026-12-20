import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

// S4 audit finding 6 (docs/archive/audits/claude-s4-stock-flows-audit-orders-till.md): a PATCH that sends the delivery fee
// and a status runs both in one database call (set_order_status_with_fee), so a refused step changes nothing (AC 5).
// The RPCs are mocked; the transaction itself is proved in pgTAP (s4_audit_orders.test.sql).
const h = vi.hoisted(() => {
  const init = () => ({
    error: null as { code?: string; message?: string; details?: string } | null,
    feeRpcCalls: [] as unknown[],
    statusCalls: [] as unknown[][],
    withFeeCalls: [] as unknown[][],
  });
  const state = init();
  return { state, reset: () => Object.assign(state, init()) };
});

const orderRow = { id: "o1", customer_phone: null, status: "phone_verified", delivery_fee_azn: null, total_azn: 30 };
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
            single: async () => ({ data: orderRow, error: null }),
            maybeSingle: async () => ({ data: orderRow, error: null }),
          }),
        }),
      }),
      rpc: async (...args: unknown[]) => {
        h.state.feeRpcCalls.push(args);
        return { data: [{ old_fee: null, new_fee: 5, total_azn: 35, status: "phone_verified" }], error: null };
      },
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
            single: async () => ({ data: orderRow, error: null }),
            maybeSingle: async () => ({ data: orderRow, error: null }),
          }),
        }),
      }),
      rpc: async (...args: unknown[]) => {
        h.state.feeRpcCalls.push(args);
        return { data: [{ old_fee: null, new_fee: 5, total_azn: 35, status: "phone_verified" }], error: null };
      },
    };
    next();
  },
}));
vi.mock("../../src/lib/rpc", () => {
  const ok = { old_status: "phone_verified", new_status: "ready_for_dispatch", delivery_fee_azn: 5, total_azn: 35, restocked_count: 0 };
  return {
    setOrderStatus: async (...args: unknown[]) => {
      h.state.statusCalls.push(args.slice(1));
      return h.state.error ? { data: null, error: h.state.error } : { data: ok, error: null };
    },
    setOrderStatusWithFee: async (...args: unknown[]) => {
      h.state.withFeeCalls.push(args.slice(1));
      return h.state.error ? { data: null, error: h.state.error } : { data: { ...ok, old_fee: null, new_fee: 5 }, error: null };
    },
  };
});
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

describe("PATCH /admin/orders/:id/status with a fee and a status (S4 audit finding 6)", () => {
  it("sends the fee and the status in one call, never the fee alone first", async () => {
    const res = await patch({ delivery_fee_azn: "5.00", status: "ready_for_dispatch" });
    expect(res.status).toBe(200);
    expect(h.state.withFeeCalls).toEqual([["o1", "ready_for_dispatch", "owner-1", 5, undefined]]);
    expect(h.state.feeRpcCalls).toHaveLength(0);
    expect(h.state.statusCalls).toHaveLength(0);
  });

  it("answers a refused assignment with 409 short_on_hand and saves no fee on its own", async () => {
    h.state.error = { code: "ST070", message: "Not enough on hand", details: '[{"variant_id": "v1", "on_hand": 0, "needed": 1}]' };
    const res = await patch({ delivery_fee_azn: "5.00", status: "ready_for_dispatch" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("short_on_hand");
    expect(h.state.feeRpcCalls).toHaveLength(0);
  });

  it("answers a closed fee with 409 fee_closed", async () => {
    h.state.error = { code: "ST051", message: "Order status closed for fee modification" };
    const res = await patch({ delivery_fee_azn: "5.00", status: "ready_for_dispatch" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("fee_closed");
  });

  it("still sets a fee alone through the fee call, and a status alone through set_order_status", async () => {
    expect((await patch({ delivery_fee_azn: "5.00" })).status).toBe(200);
    expect(h.state.feeRpcCalls).toHaveLength(1);
    expect((await patch({ status: "ready_for_dispatch" })).status).toBe(200);
    expect(h.state.statusCalls).toEqual([["o1", "ready_for_dispatch", "owner-1", undefined]]);
    expect(h.state.withFeeCalls).toHaveLength(0);
  });
});
