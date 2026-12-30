import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { addCalendarDays, bakuDayEnd, bakuDayStart, bakuTodayIso } from "@workspace/common";
import type { AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { readJson } from "./helpers/http.js";
import { createTestStore, loginStoreAdmin, type TestStore } from "./helpers/test-store.js";

/**
 * GET /admin/today against the real database and API (CI integration-e2e): the owner of a new, empty store gets the
 * same answers as from the routes it replaces (docs/archive/design-notes/admin-today-one-request.md), with zeros, not nulls.
 */
const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;
let store: TestStore;
let owner: AuthSession;

async function get<T = unknown>(path: string): Promise<T> {
  const res = await fetch(`${ORIGIN}/api${path}`, {
    headers: { ...store.headers, Authorization: `Bearer ${owner.accessToken}` },
  });
  expect(res.status, path).toBe(200);
  return readJson<T>(res);
}

interface Today {
  summary: { kpis: { pendingCurrent: number }; recentOrders: unknown[] };
  signals: Record<string, unknown>;
  agedHolds: { total: number };
  sales: { today: { revenue: number; net_profit: number }; yesterday: { revenue: number } };
  moneyPlaces: { cashBox: unknown; bank: unknown; couriers: { held: unknown[] }; debts: { items: unknown[]; open_debt: number } };
  onboarding: unknown;
  errors: string[];
}

beforeAll(async () => {
  store = await createTestStore("admin-today");
  owner = await loginStoreAdmin(ORIGIN, store);
});

afterAll(async () => {
  if (owner) await cleanupTestUser(owner.userId);
  await store?.remove();
});

describe("GET /admin/today", () => {
  it("answers the owner as the old routes do", async () => {
    const day = bakuTodayIso();
    const before = addCalendarDays(day, -1);
    const range = new URLSearchParams({
      from: bakuDayStart(`${day.slice(0, 8)}01`), to: bakuDayEnd(day),
      compareFrom: bakuDayStart(before), compareTo: bakuDayEnd(before), view: "today",
    });

    const body = await get<Today>("/admin/today");

    expect(body.errors).toEqual([]);
    expect(body.summary).toEqual(await get(`/admin/dashboard/summary?${range}`));
    expect(body.signals).toEqual(await get("/admin/inventory/signals/summary"));
    expect(body.agedHolds).toEqual(await get("/admin/orders/aged-holds?count_only=true"));
    expect(body.sales.today).toEqual(await get(`/admin/money/summary?from=${day}&to=${day}`));
    expect(body.sales.yesterday).toEqual(await get(`/admin/money/summary?from=${before}&to=${before}`));
    expect(body.moneyPlaces.cashBox).toEqual(await get("/admin/cash/box"));
    expect(body.moneyPlaces.bank).toEqual(await get("/admin/bank"));
    expect(body.moneyPlaces.couriers).toEqual(await get("/admin/couriers/cash?held=1"));
    expect(body.moneyPlaces.debts).toEqual(await get("/admin/counter/debts"));
    expect(body.onboarding).toEqual(await get("/admin/onboarding"));
  });

  it("gives an empty store zeros", async () => {
    const body = await get<Today>("/admin/today");

    expect(body.summary).toEqual({ kpis: { pendingCurrent: 0 }, recentOrders: [] });
    expect(body.signals).toMatchObject({
      low_stock_count: 0, out_of_stock_count: 0, dead_stock_count: 0, reorder_suggestions_count: 0, low_stock: [],
    });
    expect(body.agedHolds.total).toBe(0);
    expect(body.sales.today).toMatchObject({ revenue: 0, net_profit: 0 });
    expect(body.sales.yesterday.revenue).toBe(0);
    expect(body.moneyPlaces.couriers.held).toEqual([]);
    expect(body.moneyPlaces.debts).toMatchObject({ items: [], open_debt: 0 });
  });
});
