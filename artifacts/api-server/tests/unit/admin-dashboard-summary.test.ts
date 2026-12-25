import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

const h = vi.hoisted(() => ({
  authMode: "admin" as "admin" | "unauthorized" | "forbidden",
  rpcResult: { data: null as unknown, error: null as { message: string } | null },
  lastRpcArgs: null as Record<string, unknown> | null,
}));

// #538: the routes moved to requireTeam + guard(); requireTeam runs this file's requireAdmin mock (helpers/team-mock).
vi.mock("../../src/middlewares/requireTeam", async (importOriginal) => (await import("./helpers/team-mock"))
  .teamMock(await importOriginal(), (await import("../../src/middlewares/requireAdmin")).requireAdmin));
vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (
    req: { user?: unknown; admin?: unknown },
    res: { status: (c: number) => { json: (b: unknown) => void } },
    next: () => void,
  ): void => {
    if (h.authMode === "unauthorized") {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    if (h.authMode === "forbidden") {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    req.user = { id: "admin-1" };
    req.admin = {
      rpc: (_fn: string, args: Record<string, unknown>) => {
        h.lastRpcArgs = args;
        return Promise.resolve(h.rpcResult);
      },
    };
    next();
  },
}));

import dashboardRouter, {
  buildDashboardSummaryResponse,
  NON_REVENUE_ORDER_STATUSES,
  type DashboardRpcPayload,
} from "../../src/routes/admin/dashboard";
import { readJson, type JsonObject } from "../helpers/http.js";

const SAMPLE_RPC_PAYLOAD: DashboardRpcPayload = {
  // 1 delivered (100 AZN) + 1 cancelled (50 AZN) + 1 refused_at_delivery (40 AZN):
  // Revenue = 100, order_count = 3, revenue_order_count = 1 → AOV = 100.00, cancelRate = 33.33%
  current: { revenue: 100, order_count: 3, revenue_order_count: 1, pending_count: 0, cancelled_count: 1, new_customers: 2, coupon_usages: 1 },
  previous: { revenue: 200, order_count: 4, revenue_order_count: 2, pending_count: 1, cancelled_count: 2, new_customers: 4 },
  daily_revenue: [{ date: "2026-12-01", revenue: 100 }],
  status_breakdown: [
    { status: "delivered", count: 1 },
    { status: "cancelled", count: 1 },
    { status: "refused_at_delivery", count: 1 },
  ],
  top_products: [{ product_id: "prod-1", title: "Delivered Widget", units: 1, revenue: 100, image: null }],
  revenue_by_category: [{ category_id: "cat-1", title: "Electronics", revenue: 100 }],
  recent_orders: [{ id: "ord-1", status: "delivered", total_azn: 100, customer_name: "Aysel", customer_phone: "+994501112233", created_at: "2026-12-01T10:00:00.000Z" }],
  low_stock_products: [{ id: "prod-1", stock: 3, title: "Delivered Widget", image: null }],
};

describe("SHL-005 & SHL-006: GET /admin/dashboard/summary", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as unknown as { log: Record<string, unknown> }).log = {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      };
      next();
    });
    app.use(dashboardRouter);

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const { port } = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    h.authMode = "admin";
    h.rpcResult = { data: SAMPLE_RPC_PAYLOAD, error: null };
    h.lastRpcArgs = null;
  });

  it("exports cancelled and refused_at_delivery as non-revenue order statuses", () => {
    expect(NON_REVENUE_ORDER_STATUSES).toEqual(["cancelled", "refused_at_delivery"]);
  });

  it("computes AOV over non-cancelled/non-refused revenue orders and cancellation rate over all orders", () => {
    const summary = buildDashboardSummaryResponse(SAMPLE_RPC_PAYLOAD);
    expect(summary.kpis.revenueCurrent).toBe(100);
    expect(summary.kpis.ordersCurrent).toBe(3);
    expect(summary.kpis.revenueOrdersCurrent).toBe(1);
    expect(summary.kpis.aovCurrent).toBe(100); // 100 / 1, NOT 100 / 3
    expect(summary.kpis.aovPrev).toBe(100); // 200 / 2
    expect(summary.kpis.cancelRateCurrent).toBeCloseTo(33.333, 2);
    expect(summary.kpis.cancelledCurrent).toBe(1);
    expect(summary.kpis.cancelRatePrev).toBe(50);
  });

  it("returns 200 with SQL-aggregated KPIs and forwards date range + tz args to get_dashboard_summary", async () => {
    const qs = new URLSearchParams({
      from: "2026-12-01T00:00:00.000Z",
      to: "2026-12-31T23:59:59.000Z",
      compareFrom: "2026-11-01T00:00:00.000Z",
      compareTo: "2026-11-30T23:59:59.000Z",
    });

    const res = await fetch(`${baseUrl}/admin/dashboard/summary?${qs.toString()}`);
    expect(res.status).toBe(200);
    const body = await readJson<{ kpis: Record<string, number> } & JsonObject>(res);

    expect(body.kpis.revenueCurrent).toBe(100);
    expect(body.kpis.aovCurrent).toBe(100);
    expect(body.kpis.ordersCurrent).toBe(3);
    expect(body.topProducts).toHaveLength(1);
    expect(h.lastRpcArgs).toEqual({
      p_from: "2026-12-01T00:00:00.000Z",
      p_to: "2026-12-31T23:59:59.000Z",
      p_compare_from: "2026-11-01T00:00:00.000Z",
      p_compare_to: "2026-11-30T23:59:59.000Z",
      p_tz: "Asia/Baku",
    });
  });

  it("returns 400 when date query params are missing, inverted, or tz is invalid", async () => {
    expect((await fetch(`${baseUrl}/admin/dashboard/summary`)).status).toBe(400);

    const qsInverted = new URLSearchParams({
      from: "2026-12-31T00:00:00.000Z",
      to: "2026-12-01T00:00:00.000Z",
      compareFrom: "2026-11-01T00:00:00.000Z",
      compareTo: "2026-11-30T00:00:00.000Z",
    });
    expect((await fetch(`${baseUrl}/admin/dashboard/summary?${qsInverted.toString()}`)).status).toBe(400);

    const qsBadTz = new URLSearchParams({
      from: "2026-12-01T00:00:00.000Z",
      to: "2026-12-31T00:00:00.000Z",
      compareFrom: "2026-11-01T00:00:00.000Z",
      compareTo: "2026-11-30T00:00:00.000Z",
      tz: "Mars/Olympus",
    });
    expect((await fetch(`${baseUrl}/admin/dashboard/summary?${qsBadTz.toString()}`)).status).toBe(400);
  });

  it("returns 500 when the RPC fails", async () => {
    h.rpcResult = { data: null, error: { message: "db error" } };
    const qs = new URLSearchParams({
      from: "2026-12-01T00:00:00.000Z",
      to: "2026-12-31T23:59:59.000Z",
      compareFrom: "2026-11-01T00:00:00.000Z",
      compareTo: "2026-11-30T23:59:59.000Z",
    });
    const res = await fetch(`${baseUrl}/admin/dashboard/summary?${qs.toString()}`);
    expect(res.status).toBe(500);
  });

  it("enforces requireAdmin (401 without token, 403 for non-admin)", async () => {
    const qs = new URLSearchParams({
      from: "2026-12-01T00:00:00.000Z",
      to: "2026-12-31T23:59:59.000Z",
      compareFrom: "2026-11-01T00:00:00.000Z",
      compareTo: "2026-11-30T23:59:59.000Z",
    });

    h.authMode = "unauthorized";
    expect((await fetch(`${baseUrl}/admin/dashboard/summary?${qs.toString()}`)).status).toBe(401);

    h.authMode = "forbidden";
    expect((await fetch(`${baseUrl}/admin/dashboard/summary?${qs.toString()}`)).status).toBe(403);
  });
});
