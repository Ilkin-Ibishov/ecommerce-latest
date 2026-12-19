import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createStoreDb } from "../../src/lib/store-db";

const STORE = "aaaaaaaa-0000-4000-8000-000000000001";
const ORDERS = [
  {
    id: "ord-1", status: "ready_for_dispatch", customer_name: "Test", customer_phone: "+994501112233",
    delivery_address: "Baku", city: "Baku", delivery_method_name: "Courier", notes: null, courier_note: null,
    total_azn: 50, created_at: "2026-12-16T00:00:00Z", updated_at: "2026-12-16T00:00:00Z", order_items: [],
  },
];
const TRANSFERS = [{ order_id: "ord-1", amount: 15 }];

function mockSupabase() {
  const from = vi.fn((table: string) => {
    const data = table === "orders" ? ORDERS : table === "order_transfers" ? TRANSFERS : [];
    const chain: Record<string, unknown> = {
      select: () => chain, eq: () => chain, or: () => chain, order: () => chain,
      limit: () => chain, in: () => chain, is: () => chain,
      then: (res: (v: unknown) => void) => res({ data, error: null }),
    };
    return chain;
  });
  return { from, rpc: vi.fn() } as unknown as Parameters<typeof createStoreDb>[0];
}

vi.mock("../../src/middlewares/platformStatus", () => ({ platformStatus: () => (_req: unknown, _res: unknown, next: () => void) => next() }));
vi.mock("../../src/middlewares/requireCourier", () => ({
  requireCourier: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.user = { id: "courier-1" };
    req.admin = createStoreDb(mockSupabase(), STORE);
    next();
  },
}));

describe("GET /courier/orders", () => {
  let server: Server;
  let base: string;
  beforeAll(async () => {
    const app = express();
    app.use((await import("../../src/routes/courier")).default);
    await new Promise<void>((r) => { server = app.listen(0, () => r()); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("reads order_transfers through createStoreDb without throwing", async () => {
    const res = await fetch(`${base}/courier/orders`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveLength(1);
    expect(body[0].to_collect).toBe(35);
  });
});
