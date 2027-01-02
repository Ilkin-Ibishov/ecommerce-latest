import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";

/** #958: while staff_earnings_enabled is off, every EARN route answers 404 { error: "not_found" }. */
const h = vi.hoisted(() => {
  const state = { enabled: true as boolean | null, error: null as { message: string } | null, role: "admin" as "admin" | "staff" };
  return { state, reset: () => { state.enabled = true; state.error = null; state.role = "admin"; } };
});

vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("./helpers/session-stub")).session));
vi.mock("./helpers/session-stub", () => ({
  session: (req: Record<string, unknown>, _res: unknown, next: () => void): void => {
    req.user = { id: "actor-1" };
    req.userRole = h.state.role;
    req.permissions = h.state.role === "staff" ? new Set(["orders.view", "orders.manage"]) : new Set(["money.view"]);
    req.admin = {
      storeId: "store-1",
      async rpc(fn: string) {
        if (fn !== "staff_earnings_enabled") throw new Error(`Unexpected rpc: ${fn}`);
        if (h.state.error) return { data: null, error: h.state.error };
        return { data: h.state.enabled, error: null };
      },
    };
    next();
  },
}));

const { default: staffEarnings } = await import("../../src/routes/admin/staff-earnings");

let server: Server;
let base = "";
beforeAll(async () => {
  const app = express();
  app.use(staffEarnings);
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => h.reset());

const get = (path: string) => fetch(`${base}${path}`);

describe("EARN routes and the store switch", () => {
  it("answers 404 not_found on every EARN route while the switch is off", async () => {
    h.state.enabled = false;
    for (const path of ["/admin/team/results", "/admin/team/bonuses", "/admin/team/bonus-rules", "/admin/me/results"]) {
      const res = await get(path);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "not_found" });
    }
  });

  it("answers 404 before the permission check when a seller lacks money.view", async () => {
    h.state.enabled = false;
    h.state.role = "staff";
    const res = await get("/admin/team/results");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });

  it("lets the route run when the switch is on", async () => {
    const res = await get("/admin/me/results");
    expect(res.status).toBe(501);
    expect(await res.json()).toEqual({ error: "not_implemented" });
  });
});
