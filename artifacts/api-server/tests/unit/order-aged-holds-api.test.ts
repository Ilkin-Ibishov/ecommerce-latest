/**
 * Offline Express route tests for GET /api/admin/orders/aged-holds (#440 / F-07).
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createRequire } from "node:module";
import type { Request, Response, NextFunction } from "express";
import { DEFAULT_STORE_ID } from "../helpers/store.js";

const h = vi.hoisted(() => ({
  userRole: "admin" as "admin" | "staff" | "customer",
  agedHoldsRows: [] as Array<Record<string, unknown>>,
  orderMarksRows: [] as Array<Record<string, unknown>>,
  orderMarksCalls: 0,
  lastOldestHoldLte: undefined as string | undefined,
}));

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireStaffOrAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireStaffOrAdmin")).requireStaffOrAdmin));
vi.mock("../../src/middlewares/requireStaffOrAdmin", () => ({
  requireStaffOrAdmin: (req: Request, res: Response, next: NextFunction) => {
    if (h.userRole !== "admin" && h.userRole !== "staff") {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    (req as unknown as { user: { id: string }; userRole: string }).user = {
      id: "00000000-0000-4000-8000-000000000001",
    };
    (req as unknown as { userRole: string }).userRole = h.userRole;
    next();
  },
  ownerOnly: (req: Request, res: Response, next: NextFunction) => {
    if (h.userRole !== "admin") {
      res.status(403).json({ error: "owner_only" });
      return;
    }
    next();
  },
}));
vi.mock("../../src/lib/notifications", () => ({ queueNotification: vi.fn() }));
vi.mock("../../src/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("../../src/lib/logger", () => ({
  logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
}));

function makeDbMock() {
  return {
    from(table: string) {
      if (table === "order_aged_holds") {
        const q = {
          select: () => q,
          lte: (_col: string, val: string) => { h.lastOldestHoldLte = val; return q; },
          order: () => q,
          range: async (from: number, to: number) => ({
            data: h.agedHoldsRows.slice(from, to + 1),
            count: h.agedHoldsRows.length,
            error: null,
          }),
          then: <T>(onFulfilled: (v: { data: null; count: number; error: null }) => T | PromiseLike<T>) =>
            Promise.resolve({ data: null, count: h.agedHoldsRows.length, error: null }).then(onFulfilled),
        };
        return q;
      }
      if (table === "order_marks") {
        h.orderMarksCalls += 1;
        return { select: () => ({ in: async () => ({ data: h.orderMarksRows, error: null }) }) };
      }
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) };
    },
  };
}

vi.mock("../../src/lib/store-db", async (orig) => ({
  ...(await orig<object>()),
  storeDb: () => makeDbMock(),
}));

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const apiRequire = createRequire(new URL("../../package.json", import.meta.url));
  const express = apiRequire("express") as typeof import("express");
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { log: Record<string, () => void>; admin: unknown }).log = {
      error: () => {}, warn: () => {}, info: () => {}, debug: () => {},
    };
    (req as unknown as { admin: unknown }).admin = makeDbMock();
    next();
  });
  const adminOrdersRouter = await import("../../src/routes/admin/orders");
  app.use("/api", adminOrdersRouter.default);
  await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 30_000);

afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  h.userRole = "admin";
  h.agedHoldsRows = [];
  h.orderMarksRows = [];
  h.orderMarksCalls = 0;
  h.lastOldestHoldLte = undefined;
});

describe("#440 (F-07) GET /api/admin/orders/aged-holds", () => {
  it("validates hours bounds (1..8760) and count_only boolean", async () => {
    h.userRole = "staff";
    expect((await fetch(`${baseUrl}/api/admin/orders/aged-holds?hours=0`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/admin/orders/aged-holds?hours=99999`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/admin/orders/aged-holds?count_only=maybe`)).status).toBe(400);
  });

  it("count_only=true skips order_marks query and returns empty items with total", async () => {
    h.agedHoldsRows = [{ id: "ord-1", oldest_hold_at: new Date().toISOString() }];
    const res = await fetch(`${baseUrl}/api/admin/orders/aged-holds?count_only=true`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ items: [], total: 1, hours: 48 });
    expect(h.orderMarksCalls).toBe(0);
  });

  it("defaults to 48 hours, enriches order_marks, allows seller", async () => {
    h.userRole = "staff";
    h.agedHoldsRows = [{
      id: "ord-aged-1",
      status: "pending",
      source: "online",
      customer_name: "Kamran",
      customer_phone: "+994501234567",
      total_azn: 45,
      created_at: new Date(Date.now() - 50 * 3600_000).toISOString(),
      oldest_hold_at: new Date(Date.now() - 50 * 3600_000).toISOString(),
      held_units: 3,
      held_lines: 2,
      store_id: DEFAULT_STORE_ID,
    }];
    h.orderMarksRows = [{ order_id: "ord-aged-1", unanswered_calls: 3, no_answer: true }];

    const ok = await fetch(`${baseUrl}/api/admin/orders/aged-holds`);
    expect(ok.status).toBe(200);
    const data = (await ok.json()) as { items: Array<Record<string, unknown>>; total: number; hours: number };
    expect(data.hours).toBe(48);
    expect(data.total).toBe(1);
    expect(data.items[0]).toMatchObject({
      id: "ord-aged-1",
      held_units: 3,
      held_lines: 2,
      no_answer: true,
      unanswered_calls: 3,
    });
    expect(h.lastOldestHoldLte).toBeDefined();
  });
});
