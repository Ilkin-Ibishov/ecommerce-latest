import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

/** The admin's repeated reads: what one request asks the database for. */
const h = vi.hoisted(() => ({
  calls: [] as { name: string; ops: [string, unknown[]][] }[],
  answers: {} as Record<string, { data?: unknown; count?: number; error: null }>,
}));

/** A query that records every step and answers by table or function name. */
function query(name: string) {
  const entry = { name, ops: [] as [string, unknown[]][] };
  h.calls.push(entry);
  const chain: unknown = new Proxy({}, {
    get: (_t, prop: string) => {
      if (prop === "then") {
        return (resolve: (v: unknown) => unknown) => Promise.resolve(h.answers[name] ?? { data: [], count: 0, error: null }).then(resolve);
      }
      return (...args: unknown[]) => { entry.ops.push([prop, args]); return chain; };
    },
  });
  return chain;
}
const db = {
  from: (table: string) => query(table),
  rpc: (fn: string, ...args: unknown[]) => {
    const chain = query(fn);
    h.calls[h.calls.length - 1].ops.push(["args", args]);
    return chain;
  },
};

vi.mock("../../src/middlewares/requireTeam", () => ({
  requireTeam: (req: { admin: unknown; user: unknown; userRole: string }, _res: unknown, next: () => void) => {
    req.admin = db;
    req.user = { id: "00000000-0000-4000-8000-000000000001" };
    req.userRole = "admin";
    next();
  },
  guard: () => (_req: unknown, _res: unknown, next: () => void) => next(),
  can: () => true,
}));
vi.mock("../../src/lib/store-db", () => ({ storeDb: () => db }));

import dashboard from "../../src/routes/admin/dashboard";
import signals from "../../src/routes/admin/inventory-signals";
import couriers from "../../src/routes/admin/courier-handovers";
import { fetchAdminEvents } from "../../src/lib/inbox-queries";
import type { DbHandle } from "../../src/lib/store-db";
import { readJson } from "../helpers/http.js";

let server: Server;
let base: string;
beforeAll(async () => {
  const app = express();
  app.use((req, _res, next) => {
    Object.assign(req, { log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } });
    next();
  });
  app.use(dashboard, signals, couriers);
  await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function get(path: string, answers: typeof h.answers = {}) {
  h.calls = [];
  h.answers = answers;
  const res = await fetch(base + path);
  expect(res.status).toBe(200);
  return readJson<Record<string, unknown>>(res);
}
const names = () => h.calls.map((c) => c.name);

describe("admin read load", () => {
  it("the Today view reads orders only, never the dashboard function", async () => {
    const range = "from=2026-12-01T00:00:00Z&to=2026-12-31T00:00:00Z&compareFrom=2026-11-01T00:00:00Z&compareTo=2026-11-30T00:00:00Z";
    const body = await get(`/admin/dashboard/summary?${range}&view=today`, {
      orders: { data: [{ id: "o1", total_azn: "12.50" }], count: 3, error: null },
    });
    expect(names()).toEqual(["orders", "orders"]);
    expect(body).toEqual({ kpis: { pendingCurrent: 3 }, recentOrders: [{ id: "o1", total_azn: 12.5 }] });
  });

  it("the signals summary counts dead stock and reorder in the database and returns the low-stock list", async () => {
    const body = await get("/admin/inventory/signals/summary", {
      get_dead_stock_signals: { count: 4, error: null },
      get_reorder_suggestions: { count: 2, error: null },
    });
    expect(body).toEqual({ low_stock_count: 0, out_of_stock_count: 0, dead_stock_count: 4, reorder_suggestions_count: 2, low_stock: [] });
    for (const name of ["get_dead_stock_signals", "get_reorder_suggestions"]) {
      expect(h.calls.find((c) => c.name === name)?.ops[0][1][1]).toEqual({ count: "exact", head: true });
    }
  });

  it("what the couriers hold is one database call", async () => {
    const held = [{ courier_id: "k", full_name: "Kamran", total: 5, orders: 1, oldest: null }];
    const body = await get("/admin/couriers/cash?held=1", { courier_held_summary: { data: held, error: null } });
    expect(names()).toEqual(["courier_held_summary"]);
    expect(body).toEqual({ held });
  });

  it("the bell count reads only past the seen marker and skips the actor names", async () => {
    h.calls = [];
    const seenAt = new Date(Date.now() - 60_000).toISOString();
    h.answers = {
      admin_inbox_seen: { data: { seen_at: seenAt }, error: null },
      audit_log: { data: [{ id: 1, created_at: new Date().toISOString(), changes: {} }], error: null },
    };
    const { events } = await fetchAdminEvents(db as unknown as DbHandle, "u1", { unreadOnly: true });
    expect(events.map((e) => e.unread)).toEqual([true]);
    expect(names()).not.toContain("users");
    const orders = h.calls.find((c) => c.name === "orders");
    expect(orders?.ops).toContainEqual(["gte", ["created_at", seenAt]]);
  });
});
