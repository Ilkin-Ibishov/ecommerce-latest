import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { createStockedVariant } from "./helpers/stocked-variant.js";
import { serviceClient } from "./helpers/store.js";
import { readJson, type JsonObject } from "./helpers/http.js";

/**
 * S4 WP2 through Express (AC 13-16): the lookup names reserved units, a seller cannot release a hold or
 * void, the owner's inbox lists a till correction and a seller's does not, a same-day void works, and a
 * pick-up records its method. The ledger itself is proven in supabase/tests/s4_till.test.sql.
 * Needs the API server (CI integration-e2e).
 */
const BASE = `http://localhost:${process.env.PORT || "5000"}/api`;
const db = serviceClient();

let session: AuthSession;

const call = (method: string, path: string, body?: unknown) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const setRole = (role: string) => db.from("users").update({ role }).eq("id", session.userId);
const sale = (variantId: string, quantity: number, extra: Record<string, unknown> = {}) => ({
  id: randomUUID(), sold_at: new Date().toISOString(), payment_method: "cash", displayed_total: 10 * quantity,
  lines: [{ variant_id: variantId, quantity, charged_unit_price: 10, ...extra }],
});
const skuOf = async (variantId: string) =>
  (await db.from("product_variants").select("sku").eq("id", variantId).single()).data!.sku as string;
const hold = async (variantId: string, quantity: number, agreed: number, paid: number) => {
  const { data, error } = await db.from("reservations").insert({
    reservation_number: `RES-S4-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, variant_id: variantId, quantity,
    customer_name: "Test", customer_phone: "+994000000000", agreed_price: agreed, paid_amount: paid, created_by: session.userId,
  }).select("id").single();
  if (error || !data) throw new Error(`hold: ${error?.message}`);
  return data.id as string;
};

beforeAll(async () => {
  session = await loginTestUser(`http://localhost:${process.env.PORT || "5000"}`, generatePhone());
});

afterAll(async () => {
  if (!session) return;
  await setRole("customer");
  await cleanupTestUser(session.userId);
});

describe("S4 till and holds through the API", () => {
  it("AC13: the lookup names reserved units and a seller cannot release the hold", async () => {
    await setRole("staff");
    const v = await createStockedVariant(db, session.userId, 3);
    const holdId = await hold(v, 2, 20, 0);
    const res = await call("GET", `/admin/counter/lookup?q=${encodeURIComponent(await skuOf(v))}`);
    expect(res.status).toBe(200);
    const body = await readJson<{ items: Array<{ variant_id: string } & JsonObject> }>(res);
    const item = body.items.find((i: { variant_id: string }) => i.variant_id === v);
    expect(item).toMatchObject({ on_hand: 3, available: 1, reserved_quantity: 2 });
    expect((await call("POST", `/admin/reservations/${holdId}/release`, { reason: "x" })).status).toBe(403);
  });

  it("AC11/AC14: a seller's count posts the sale and the owner's inbox lists it; a seller's does not", async () => {
    await setRole("staff");
    const v = await createStockedVariant(db, session.userId, 1);
    expect((await call("POST", "/admin/counter/sales", sale(v, 3, { counted_quantity: 2.5 }))).status).toBe(400);
    const posted = await call("POST", "/admin/counter/sales", sale(v, 3, { counted_quantity: 3 }));
    expect(posted.status).toBe(201);
    expect((await readJson(posted)).status).toBe("posted");
    const refused = await call("POST", "/admin/counter/sales", sale(v, 3, { counted_quantity: 4 }));
    expect(refused.status).toBe(409);
    expect((await readJson(refused)).code).toBe("ST077");

    const staffInbox = await readJson(await call("GET", "/admin/inbox"));
    expect(staffInbox.events).toBeNull();

    await setRole("admin");
    const inbox = await readJson<{ events: Array<{ kind: string; sku?: string } & JsonObject> }>(await call("GET", "/admin/inbox"));
    const sku = await skuOf(v);
    const event = inbox.events.find((e: { kind: string; sku?: string }) => e.kind === "till_correction" && e.sku === sku);
    expect(event).toMatchObject({ actor_id: session.userId, units: 2 });
  });

  it("AC15: a seller cannot void; the owner voids on the same Baku day with a reason", async () => {
    await setRole("staff");
    const v = await createStockedVariant(db, session.userId, 2);
    const body = sale(v, 1);
    expect((await call("POST", "/admin/counter/sales", body)).status).toBe(201);
    expect((await call("POST", `/admin/counter/sales/${body.id}/void`, { reason: "x" })).status).toBe(403);
    await setRole("admin");
    const voided = await call("POST", `/admin/counter/sales/${body.id}/void`, { reason: "wrong item" });
    expect(voided.status).toBe(200);
  });

  it("AC16: a pick-up writes a till sale paid by the deposit and the chosen method", async () => {
    await setRole("staff");
    const v = await createStockedVariant(db, session.userId, 1);
    const holdId = await hold(v, 1, 30, 20);
    const res = await call("POST", `/admin/reservations/${holdId}/fulfil`, { final_payment: 10, payment_method: "card" });
    expect(res.status).toBe(200);
    const { data: r } = await db.from("reservations").select("status, counter_sale_id").eq("id", holdId).single();
    expect(r?.status).toBe("fulfilled");
    const { data: s } = await db.from("counter_sales").select("total_amount, deposit_amount, payment_method, status").eq("id", r!.counter_sale_id!).single();
    expect(s).toMatchObject({ total_amount: 30, deposit_amount: 20, payment_method: "card", status: "posted" });
  });
});
