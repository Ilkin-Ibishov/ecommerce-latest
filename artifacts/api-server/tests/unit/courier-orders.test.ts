import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createStoreDb } from "../../src/lib/store-db";
import { readJson } from "../helpers/http.js";

const STORE = "aaaaaaaa-0000-4000-8000-000000000001";
const ORDERS = [
  {
    id: "ord-1", status: "ready_for_dispatch", customer_name: "Test", customer_phone: "+994501112233",
    delivery_address: "Baku", city: "Baku", delivery_method_name: "Courier", notes: null, courier_note: null,
    building: "12A", entrance: "2", floor: null, apartment: "41", landmark: null, delivery_lat: 40.4093, delivery_lng: 49.8671,
    total_azn: 50, created_at: "2026-12-16T00:00:00Z", updated_at: "2026-12-16T00:00:00Z", order_items: [],
    promised_from: "2026-12-18", promised_to: "2026-12-18", delivery_time_choice: "date", delivery_slot_start: "10:00:00", delivery_slot_end: "14:00:00",
  },
  {
    id: "ord-2", status: "delivered", customer_name: "Done", customer_phone: "+994501112244",
    delivery_address: "Baku", city: "Baku", delivery_method_name: "Courier", notes: null, courier_note: null,
    building: "7", entrance: "1", floor: "3", apartment: "9", landmark: "Metro", delivery_lat: 40.4, delivery_lng: 49.8,
    total_azn: 20, created_at: "2026-12-16T00:00:00Z", updated_at: "2026-12-16T00:00:00Z", order_items: [],
  },
];
ORDERS.push({
  ...ORDERS[0]!, id: "ord-3", status: "shipped", customer_name: "No pin", delivery_lat: null, delivery_lng: null,
} as unknown as (typeof ORDERS)[number]);
// Open deliveries come first, so rows are found by id.
type CourierOrder = Record<string, unknown> & { id: string };
const byId = (body: CourierOrder[], id: string) => body.find((o) => o.id === id)!;
const TRANSFERS = [{ order_id: "ord-1", amount: 15 }];
// #287: ord-1 is a gift; the delivered ord-2 has a gift row too, which the courier no longer gets.
const GIFTS = [
  { order_id: "ord-1", recipient_name: "Leyla", recipient_phone: "+994505556677", call_first: "recipient", hide_prices: true, payer: "sender" },
  { order_id: "ord-2", recipient_name: "Old", recipient_phone: "+994505556600", call_first: "sender", hide_prices: false, payer: "sender" },
];

function mockSupabase() {
  const from = vi.fn((table: string) => {
    const data = table === "orders" ? ORDERS : table === "order_transfers" ? TRANSFERS : table === "order_recipients" ? GIFTS : [];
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

  it("#287 gives the gift recipient for an open delivery only", async () => {
    const body = await readJson<CourierOrder[]>(await fetch(`${base}/courier/orders`));
    expect(byId(body, "ord-1").gift).toEqual({
      recipient_name: "Leyla", recipient_phone: "+994505556677", call_first: "recipient", hide_prices: true, payer: "sender" });
    expect(byId(body, "ord-2").gift).toBeNull();
    expect(byId(body, "ord-3").gift).toBeNull();
  });

  it("reads order_transfers through createStoreDb without throwing", async () => {
    const res = await fetch(`${base}/courier/orders`);
    expect(res.status).toBe(200);
    const body = await readJson<CourierOrder[]>(res);
    expect(body).toHaveLength(3);
    expect(byId(body, "ord-1").to_collect).toBe(35);
  });

  it("says when the customer expects the order (#506, #508)", async () => {
    const body = await readJson<CourierOrder[]>(await fetch(`${base}/courier/orders`));
    expect(byId(body, "ord-1")).toMatchObject({
      promised_from: "2026-12-18", promised_to: "2026-12-18", delivery_time_choice: "date",
      delivery_slot_start: "10:00", delivery_slot_end: "14:00", next_delivery_date: null,
    });
    expect(byId(body, "ord-2")).toMatchObject({ promised_from: null, delivery_time_choice: null, delivery_slot_start: null });
  });

  it("shows the address details on an open order and hides them once it is finished (#500, BR-19)", async () => {
    const body = await readJson<CourierOrder[]>(await fetch(`${base}/courier/orders`));
    expect(byId(body, "ord-1").address_details).toEqual({ building: "12A", entrance: "2", floor: null, apartment: "41", landmark: null });
    expect(byId(body, "ord-2").address_details).toBeNull();
    expect(byId(body, "ord-2").customer_phone).toBeNull();
  });

  it("gives the map pin on an open order and hides it once it is finished (#503, BR-19)", async () => {
    const body = await readJson<CourierOrder[]>(await fetch(`${base}/courier/orders`));
    expect(byId(body, "ord-1").location).toEqual({ lat: 40.4093, lng: 49.8671 });
    expect(byId(body, "ord-2").location).toBeNull();
    expect(byId(body, "ord-3").location).toBeNull();
  });
});
