import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { createStockedVariant } from "./helpers/stocked-variant.js";
import { createTestStore, type TestStore } from "./helpers/test-store.js";
import { readJson, type JsonObject } from "./helpers/http.js";

/**
 * #506, #508, #617 through Express and the database: the owner sets hours and switches them on, a customer picks up without a city or address on a
 * chosen day, the last place goes once, and closing the day names the order. Own store, because a delivery method
 * changes what every order of a store has to answer. Needs the API server (CI integration-e2e).
 */
const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;
type Slot = { id: string; start: string; full: boolean };
type Day = { date: string; slots: Slot[] | null };

let store: TestStore;
let session: AuthSession;
let methodId: string;
let productId: string;

const call = async <T = JsonObject>(method: string, path: string, body?: unknown) => {
  const res = await fetch(`${ORIGIN}/api${path}`, {
    method,
    headers: { ...store.headers, Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await readJson<T>(res) };
};
const order = (delivery_time?: unknown) => call("POST", "/orders", {
  items: [{ product_id: productId, quantity: 1 }], customer_name: "Test", customer_phone: session.phone,
  displayed_total: 10, displayed_delivery_fee: 0, delivery_method_id: methodId, delivery_time,
});
const days = async () => (await call("GET", `/delivery-methods/${methodId}/days`)).body.days as Day[];

beforeAll(async () => {
  store = await createTestStore("delivery-time");
  session = await loginTestUser(ORIGIN, generatePhone(), store.headers);
  const { error } = await store.db.from("users").update({ role: "admin" }).eq("id", session.userId);
  if (error) throw new Error(`users: ${error.message}`);
  const variantId = await createStockedVariant(store.db, session.userId, 10, 10);
  const variant = await store.db.from("product_variants").select("product_id").eq("id", variantId).single();
  if (variant.error) throw new Error(`product_variants: ${variant.error.message}`);
  productId = variant.data.product_id;
  const method = await store.db.from("delivery_methods").insert({
    store_id: store.id, name: "Mağazadan götürmə", price: 0, reach_all: true, is_pickup: true, kind: "pickup", eta_min_days: 0, eta_max_days: 1,
  }).select("id").single();
  if (method.error) throw new Error(`delivery_methods: ${method.error.message}`);
  methodId = method.data.id;
});

afterAll(async () => {
  if (session) await cleanupTestUser(session.userId);
  await store?.remove();
});

describe("a pickup with a chosen day and hours (#506, #508)", () => {
  // One test, because a customer can have at most 3 open orders (OR014) and tests run in random order.
  it("promises dates, takes the last place once, names the order when the day is closed, and refuses no answer (#508 step 6)", async () => {
    const added = await call("POST", "/admin/delivery-schedule/slots", { is_pickup: true, start: "10:00", end: "14:00", capacity: 1 });
    expect(added).toMatchObject({ status: 200, body: { slots: [{ is_pickup: true, start: "10:00", end: "14:00", capacity: 1 }] } });
    // #617: the hours count only once the store switches them on.
    expect((await days()).at(-1)!.slots).toBeNull();
    expect(await call("PATCH", "/admin/settings", { delivery_slots_enabled: "true" })).toMatchObject({ status: 200 });
    const { body: listed } = await call<{ methods: JsonObject[] }>("GET", "/delivery-methods");
    expect(listed.methods[0]).toMatchObject({ id: methodId, promised_from: expect.any(String), promised_to: expect.any(String) });

    const day = (await days()).at(-1)!;
    const slot = day.slots![0]!;
    expect(slot).toMatchObject({ start: "10:00", full: false });
    const time = { choice: "date", date: day.date, slot_id: slot.id };

    const placed = await order(time);
    expect(placed).toMatchObject({ status: 201, body: {
      promised_from: day.date, promised_to: day.date, delivery_time_choice: "date", delivery_slot_start: "10:00", delivery_slot_end: "14:00" } });
    expect((await days()).at(-1)!.slots![0]!.full).toBe(true);
    expect(await order(time)).toMatchObject({ status: 409, body: { error: "delivery_slot_full" } });

    const tracked = await call("GET", `/profile/orders/${placed.body.orderId}`);
    expect(tracked.body).toMatchObject({ is_pickup: true, delivery_method_name: "Mağazadan götürmə", promised_from: day.date, delivery_slot_start: "10:00" });

    const closed = await call("POST", "/admin/delivery-schedule/closed-days", { day: day.date });
    expect(closed).toMatchObject({ status: 200, body: { affected_orders: 1, closed_days: [{ day: day.date }] } });
    expect(await order(time)).toMatchObject({ status: 409, body: { error: "delivery_date_unavailable" } });

    expect(await order({ choice: "date", date: "2099-01-05" })).toMatchObject({ status: 400, body: { error: "delivery_date_too_far" } });
    expect(await order({ choice: "asap" })).toMatchObject({ status: 201, body: { delivery_time_choice: "asap", delivery_slot_start: null } });
    expect(await order()).toMatchObject({ status: 400, body: { error: "delivery_time_required" } });
  });
});
