import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { call, startApp } from "./helpers/rbac-app";

// #506, #508: POST /orders with a time answer, and a pickup without a city or an address.
const h = vi.hoisted(() => {
  const init = () => ({
    delivery: null as Record<string, unknown> | null,
    placed: { ok: true } as Record<string, unknown>,
    placeCalls: [] as Array<Record<string, unknown>>,
    row: null as Record<string, unknown> | null,
  });
  const state = init();
  return { state, reset: () => Object.assign(state, init()) };
});
const pass = () => (_q: unknown, _s: unknown, next: () => void) => next();
vi.mock("../../src/middlewares/platformStatus", () => ({ platformStatus: pass }));
vi.mock("../../src/middlewares/rateLimits", () => ({ orderRateLimit: pass() }));
vi.mock("../../src/middlewares/requireUser", () => ({
  requireUser: (req: Record<string, unknown>, _s: unknown, next: () => void) => { req.authUser = { id: "u1" }; next(); },
}));
vi.mock("../../src/lib/notifications", () => ({ queueNotification: async () => {} }));
vi.mock("../../src/lib/store-db", () => ({
  storeDb: () => {
    const c: Record<string, unknown> = { from: () => c, select: () => c, eq: () => c, maybeSingle: async () => ({ data: h.state.row, error: null }) };
    return c;
  },
}));
vi.mock("../../src/services/order-quote", () => ({
  quoteOrder: async () => ({ ok: true, quote: { subtotal: 10, discount: 0, deliveryFee: 0, netGoods: 10, total: 10, couponId: null, items: [], delivery: h.state.delivery } }),
}));
vi.mock("../../src/lib/place-order", () => ({
  resolveVerifiedUserPhone: async () => ({ ok: true, phone: "+994501112233" }),
  placeOrder: async (_db: unknown, input: Record<string, unknown>) => { h.state.placeCalls.push(input); return h.state.placed; },
}));

let app: Awaited<ReturnType<typeof startApp>>;
beforeAll(async () => { app = await startApp([(await import("../../src/routes/orders")).default]); });
afterAll(() => app.close());
beforeEach(() => h.reset());

const ID = "11111111-1111-4111-8111-111111111111";
const pickup = { city: null, methodId: ID, methodName: "Mağazadan götürmə", isPickup: true };
const courier = { city: "Bakı", methodId: ID, methodName: "Kuryer", isPickup: false };
const body = { items: [{ product_id: ID, quantity: 1 }], customer_name: "Aysel", customer_phone: "+994501112233", displayed_total: 10, displayed_delivery_fee: 0, delivery_method_id: ID, delivery_time: { choice: "asap" } };
const time = { choice: "date", date: "2026-12-31", slot_id: ID };

describe("POST /orders: how and when", () => {
  it("places a pickup without an address, under the method's name, and answers the saved dates", async () => {
    h.state.delivery = pickup;
    h.state.row = { promised_from: "2026-12-31", promised_to: "2026-12-31", delivery_time_choice: "date", delivery_slot_start: "10:00:00", delivery_slot_end: "14:00:00" };
    const r = await call(app.base, "POST", "/orders", { ...body, delivery_time: time });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ promised_from: "2026-12-31", delivery_time_choice: "date", delivery_slot_start: "10:00", delivery_slot_end: "14:00" });
    expect(h.state.placeCalls[0]).toMatchObject({ deliveryAddress: "Mağazadan götürmə", delivery: pickup, deliveryTime: time });
  });

  it("keeps a pickup out of the address book and off the map, whatever the page still sends", async () => {
    h.state.delivery = pickup;
    await call(app.base, "POST", "/orders", {
      ...body, address_details: { floor: "5" }, save_address: true, delivery_location: { lat: 40.4, lng: 49.8, source: "pin" },
    });
    expect(h.state.placeCalls[0]).toMatchObject({ addressDetails: null, addressBook: null, location: null });
  });

  it("asks a delivery for its address, on a store with and without methods", async () => {
    for (const delivery of [courier, null]) {
      h.state.delivery = delivery;
      for (const delivery_address of [undefined, "  "]) {
        const r = await call(app.base, "POST", "/orders", { ...body, delivery_address });
        expect(r.status).toBe(400);
      }
    }
    expect(h.state.placeCalls).toHaveLength(0);
  });

  it("refuses an order without a time answer on a store with methods, for delivery and pickup (#508 step 6)", async () => {
    const { delivery_time: _none, ...noTime } = body;
    for (const delivery of [courier, pickup]) {
      h.state.delivery = delivery;
      const r = await call(app.base, "POST", "/orders", { ...noTime, city: "Bakı", delivery_address: "Nizami 3" });
      expect(r).toEqual({ status: 400, body: { error: "delivery_time_required" } });
    }
    expect(h.state.placeCalls).toHaveLength(0);
  });

  it("asks a store without methods for no time", async () => {
    const { delivery_time: _none, delivery_method_id: _m, ...noTime } = body;
    const r = await call(app.base, "POST", "/orders", { ...noTime, delivery_address: "Nizami 3" });
    expect(r.status).toBe(201);
    expect(h.state.placeCalls[0]).toMatchObject({ deliveryAddress: "Nizami 3", deliveryTime: null });
    expect(r.body).toMatchObject({ promised_from: null, delivery_time_choice: null });
  });

  it("refuses a day that is not on the calendar, or none with choice date", async () => {
    h.state.delivery = courier;
    for (const delivery_time of [{ choice: "date" }, { choice: "date", date: "2026-02-31" }, { choice: "later" }]) {
      expect((await call(app.base, "POST", "/orders", { ...body, delivery_address: "Nizami 3", delivery_time })).status).toBe(400);
    }
    expect(h.state.placeCalls).toHaveLength(0);
  });

  it("passes on that the hours filled up in the meantime", async () => {
    h.state.delivery = courier;
    h.state.placed = { ok: false, status: 409, body: { error: "delivery_slot_full", code: "OR022" } };
    const r = await call(app.base, "POST", "/orders", { ...body, delivery_address: "Nizami 3", delivery_time: time });
    expect(r).toEqual({ status: 409, body: { error: "delivery_slot_full", code: "OR022" } });
  });
});
