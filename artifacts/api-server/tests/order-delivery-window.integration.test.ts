import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bakuTodayIso } from "@workspace/common";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { createStockedVariant } from "./helpers/stocked-variant.js";
import { createTestStore, type TestStore } from "./helpers/test-store.js";
import { readJson, type JsonObject } from "./helpers/http.js";

/**
 * #614 integration tests through Express and the real database (needs CI integration-e2e).
 */
const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;

let store: TestStore;
let owner: AuthSession;
let customer: AuthSession;
let productId: string;
let variantId: string;

const call = async <T = JsonObject>(token: string, method: string, path: string, body?: unknown) => {
  const res = await fetch(`${ORIGIN}/api${path}`, {
    method,
    headers: { ...store.headers, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await readJson<T>(res).catch(() => ({}) as Partial<T>) };
};

const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

beforeAll(async () => {
  store = await createTestStore("order-window-614");
  owner = await loginTestUser(ORIGIN, generatePhone(), store.headers);
  customer = await loginTestUser(ORIGIN, generatePhone(), store.headers);
  const { error } = await store.db.from("users").update({ role: "admin" }).eq("id", owner.userId);
  if (error) throw new Error(`users: ${error.message}`);
  variantId = await createStockedVariant(store.db, owner.userId, 20, 10);
  const variant = await store.db.from("product_variants").select("product_id").eq("id", variantId).single();
  if (variant.error) throw new Error(`product_variants: ${variant.error.message}`);
  productId = variant.data.product_id;
});

afterAll(async () => {
  if (owner) await cleanupTestUser(owner.userId);
  if (customer) await cleanupTestUser(customer.userId);
  await store?.remove();
});

describe("agreed delivery window (#614)", () => {
  const today = bakuTodayIso();
  const tomorrow = addDays(today, 1);
  const yesterday = addDays(today, -1);

  it("enforces role, validation, 404 and closed-status guards on PATCH /admin/orders/:id/delivery-window", async () => {
    const { data: order, error } = await store.db
      .from("orders")
      .insert({
        store_id: store.id,
        status: "pending",
        user_id: customer.userId,
        customer_name: "Window Test",
        customer_phone: customer.phone,
        delivery_address: "Baku 1",
        subtotal_azn: 10,
        discount_azn: 0,
        delivery_fee_azn: 0,
        total_azn: 10,
        is_pickup: false,
      })
      .select("id")
      .single();
    if (error) throw error;

    expect((await call(customer.accessToken, "PATCH", `/admin/orders/${order.id}/delivery-window`, { date: tomorrow })).status).toBe(403);
    expect((await call(owner.accessToken, "PATCH", "/admin/orders/00000000-0000-4000-8000-000000000000/delivery-window", { date: tomorrow })).status).toBe(404);
    expect((await call(owner.accessToken, "PATCH", `/admin/orders/${order.id}/delivery-window`, { date: yesterday, start: "10:00", end: "12:00" })).status).toBe(400);
    expect((await call(owner.accessToken, "PATCH", `/admin/orders/${order.id}/delivery-window`, { date: tomorrow, start: "18:00", end: "14:00" })).status).toBe(400);

    const saved = await call(owner.accessToken, "PATCH", `/admin/orders/${order.id}/delivery-window`, {
      date: tomorrow,
      start: "14:00",
      end: "18:00",
    });
    expect(saved).toMatchObject({
      status: 200,
      body: { changed: true, promised_from: tomorrow, promised_to: tomorrow, delivery_slot_start: "14:00", delivery_slot_end: "18:00" },
    });

    await store.db.from("orders").update({ status: "shipped" }).eq("id", order.id);
    const closed = await call(owner.accessToken, "PATCH", `/admin/orders/${order.id}/delivery-window`, { date: tomorrow, start: "10:00", end: "12:00" });
    expect(closed).toMatchObject({ status: 409, body: { error: "delivery_window_closed" } });
  });

  it("keeps ASAP unchanged when confirming without a window, and confirms atomically with a window", async () => {
    const { data: asapOrder, error: err1 } = await store.db
      .from("orders")
      .insert({
        store_id: store.id,
        status: "pending",
        user_id: customer.userId,
        customer_name: "ASAP Test",
        customer_phone: customer.phone,
        delivery_address: "Baku 2",
        subtotal_azn: 10,
        discount_azn: 0,
        delivery_fee_azn: 0,
        total_azn: 10,
        delivery_time_choice: "asap",
        promised_from: today,
        promised_to: tomorrow,
      })
      .select("id")
      .single();
    if (err1) throw err1;

    const okConfirm = await call(owner.accessToken, "PATCH", `/admin/orders/${asapOrder.id}/status`, { status: "phone_verified" });
    expect(okConfirm.status).toBe(200);
    const { data: afterAsap } = await store.db
      .from("orders")
      .select("status, delivery_time_choice, promised_from, promised_to")
      .eq("id", asapOrder.id)
      .single();
    expect(afterAsap).toEqual({
      status: "phone_verified",
      delivery_time_choice: "asap",
      promised_from: today,
      promised_to: tomorrow,
    });
    const { count: asapChanges } = await store.db
      .from("order_window_changes")
      .select("id", { count: "exact", head: true })
      .eq("order_id", asapOrder.id);
    expect(asapChanges).toBe(0);

    // Non-acceptance status change refuses delivery_window.
    const nonAccept = await call(owner.accessToken, "PATCH", `/admin/orders/${asapOrder.id}/status`, {
      status: "ready_for_dispatch",
      delivery_window: { date: tomorrow, start: "10:00", end: "12:00" },
    });
    expect(nonAccept).toMatchObject({ status: 400, body: { error: "delivery_window_only_at_acceptance" } });
  });

  it("confirms a pending order with a window in one step and lists the change with who made it", async () => {
    const { data: order, error } = await store.db
      .from("orders")
      .insert({
        store_id: store.id,
        status: "pending",
        user_id: customer.userId,
        customer_name: "Confirm Window",
        customer_phone: customer.phone,
        delivery_address: "Baku 4",
        subtotal_azn: 10,
        discount_azn: 0,
        delivery_fee_azn: 0,
        total_azn: 10,
        delivery_time_choice: "asap",
        promised_from: today,
        promised_to: tomorrow,
      })
      .select("id")
      .single();
    if (error) throw error;

    // A refused window leaves the order pending.
    const refused = await call(owner.accessToken, "PATCH", `/admin/orders/${order.id}/status`, {
      status: "phone_verified",
      delivery_window: { date: tomorrow, start: "18:00", end: "14:00" },
    });
    expect(refused.status).toBe(400);
    const { data: still } = await store.db.from("orders").select("status").eq("id", order.id).single();
    expect(still?.status).toBe("pending");

    const confirmed = await call(owner.accessToken, "PATCH", `/admin/orders/${order.id}/status`, {
      status: "phone_verified",
      delivery_window: { date: tomorrow, start: "14:00", end: "18:00" },
    });
    expect(confirmed.status).toBe(200);
    const { data: after } = await store.db
      .from("orders")
      .select("status, delivery_time_choice, promised_from, promised_to, delivery_slot_start, delivery_slot_end")
      .eq("id", order.id)
      .single();
    expect(after).toEqual({
      status: "phone_verified",
      delivery_time_choice: "date",
      promised_from: tomorrow,
      promised_to: tomorrow,
      delivery_slot_start: "14:00:00",
      delivery_slot_end: "18:00:00",
    });

    const history = await call<{ items: JsonObject[] }>(owner.accessToken, "GET", `/admin/orders/${order.id}/delivery-window/history`);
    expect(history.status).toBe(200);
    expect(history.body.items).toHaveLength(1);
    expect(history.body.items?.[0]).toMatchObject({
      changed_by: owner.userId,
      new_value: { promised_from: tomorrow, delivery_slot_start: "14:00", delivery_slot_end: "18:00" },
    });
    expect(history.body.items?.[0]).toHaveProperty("changed_by_name");
    expect((await call(customer.accessToken, "GET", `/admin/orders/${order.id}/delivery-window/history`)).status).toBe(403);
  });

  it("saves manual order and window atomically", async () => {
    const base = {
      source: "phone",
      customer_name: "Manual 614",
      customer_phone: generatePhone(),
      delivery_address: "Baku 3",
      items: [{ product_id: productId, variant_id: variantId, quantity: 1 }],
      displayed_total: 10,
    };

    const bad = await call(owner.accessToken, "POST", "/admin/orders/manual", {
      ...base,
      delivery_window: { date: yesterday, start: "10:00", end: "12:00" },
    });
    expect(bad.status).toBe(400);

    const ok = await call<{ order_id: string }>(owner.accessToken, "POST", "/admin/orders/manual", {
      ...base,
      delivery_window: { date: tomorrow, start: "15:00", end: "19:00" },
    });
    expect(ok.status).toBe(201);
    const { data: created } = await store.db
      .from("orders")
      .select("delivery_slot_start, delivery_slot_end, promised_from")
      .eq("id", ok.body.order_id ?? "")
      .single();
    expect(created).toEqual({
      promised_from: tomorrow,
      delivery_slot_start: "15:00:00",
      delivery_slot_end: "19:00:00",
    });
  });
});
