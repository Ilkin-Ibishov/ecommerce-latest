import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

// #504 (spec 12.2 FR-21, FR-22): the address change and the courier's pin fix. The database checks who may change
// what and keeps the history (supabase/tests/order_address_change.test.sql); this checks what the routers send it.
const h = vi.hoisted(() => {
  const state = {
    rpcCalls: [] as Array<{ fn: string; params: Record<string, unknown> }>,
    rpcError: null as { code?: string; message: string } | null,
    rpcData: { changed: true, courier_id: "c1", notify_courier: true } as unknown,
  };
  const db = {
    async rpc(fn: string, params: Record<string, unknown>) {
      state.rpcCalls.push({ fn, params });
      return state.rpcError ? { data: null, error: state.rpcError } : { data: state.rpcData, error: null };
    },
  };
  return { state, db };
});

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireStaffOrAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireStaffOrAdmin")).requireStaffOrAdmin));
vi.mock("../../src/middlewares/requireStaffOrAdmin", () => ({
  requireStaffOrAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void): void => {
    req.user = { id: "actor-1" };
    req.userRole = "staff";
    req.admin = h.db;
    next();
  },
}));
vi.mock("../../src/middlewares/requireCourier", () => ({
  requireCourier: (req: Record<string, unknown>, _res: unknown, next: () => void): void => {
    req.user = { id: "courier-1" };
    req.admin = h.db;
    next();
  },
}));
vi.mock("../../src/middlewares/platformStatus", () => ({ platformStatus: () => (_req: unknown, _res: unknown, next: () => void) => next() }));

let server: Server;
let base: string;
beforeAll(async () => {
  const express = (await import("express")).default;
  const app = express();
  app.use(express.json());
  app.use((await import("../../src/routes/admin/order-address")).default);
  app.use((await import("../../src/routes/courier")).default);
  await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => {
  h.state.rpcCalls = [];
  h.state.rpcError = null;
  h.state.rpcData = { changed: true, courier_id: "c1", notify_courier: true };
});

const send = (method: string, path: string, body: unknown) =>
  fetch(`${base}${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("PATCH /admin/orders/:id/address", () => {
  it("sends the new address and the reason for the token's user", async () => {
    const res = await send("PATCH", "/admin/orders/o1/address",
      { address: { delivery_address: "Xətai 10", floor: "3", lat: 40.41, lng: 49.86 }, reason: " Müştəri zəng etdi " });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ changed: true, notify_courier: true });
    expect(h.state.rpcCalls[0]).toEqual({ fn: "change_order_address", params: {
      p_order: "o1", p_actor: "actor-1", p_address: { delivery_address: "Xətai 10", floor: "3", lat: 40.41, lng: 49.86 },
      p_reason: "Müştəri zəng etdi",
    } });
  });

  it("refuses an empty change, half a pin and a pin abroad before saving", async () => {
    expect((await send("PATCH", "/admin/orders/o1/address", { address: {} })).status).toBe(400);
    expect((await send("PATCH", "/admin/orders/o1/address", { address: { lat: 40.41 } })).status).toBe(400);
    expect((await send("PATCH", "/admin/orders/o1/address", { address: { lat: 40.41, lng: null } })).status).toBe(400);
    expect((await send("PATCH", "/admin/orders/o1/address", { address: { lat: 48.85, lng: 2.35 } })).status).toBe(400);
    expect(h.state.rpcCalls).toHaveLength(0);
  });

  it("answers the owner-only and reason rules after dispatch with their codes", async () => {
    h.state.rpcError = { code: "OR015", message: "After dispatch only the owner changes the address" };
    const owner = await send("PATCH", "/admin/orders/o1/address", { address: { delivery_address: "X" } });
    expect(owner.status).toBe(403);
    expect((await owner.json()).error).toBe("address_change_owner_only");
    h.state.rpcError = { code: "OR016", message: "A reason is required after dispatch" };
    const reason = await send("PATCH", "/admin/orders/o1/address", { address: { delivery_address: "X" } });
    expect(reason.status).toBe(400);
    expect((await reason.json()).error).toBe("reason_required");
  });
});

describe("POST /courier/orders/:id/pin", () => {
  it("saves the courier's point for their delivery", async () => {
    const res = await send("POST", "/courier/orders/o1/pin", { lat: 40.4101, lng: 49.8602 });
    expect(res.status).toBe(200);
    expect(h.state.rpcCalls[0]).toEqual({ fn: "courier_fix_pin", params: { p_order: "o1", p_courier: "courier-1", p_lat: 40.4101, p_lng: 49.8602 } });
  });

  it("refuses a point abroad and another courier's delivery", async () => {
    expect((await send("POST", "/courier/orders/o1/pin", { lat: 48.85, lng: 2.35 })).status).toBe(400);
    expect(h.state.rpcCalls).toHaveLength(0);
    h.state.rpcError = { code: "DL030", message: "Not your delivery" };
    expect((await send("POST", "/courier/orders/o1/pin", { lat: 40.41, lng: 49.86 })).status).toBe(403);
  });
});
