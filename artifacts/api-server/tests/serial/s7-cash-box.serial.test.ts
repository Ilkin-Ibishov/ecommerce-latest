import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { loginTestUser, type AuthSession } from "../helpers/auth.js";
import { cleanupTestUser } from "../helpers/cleanup.js";
import { generatePhone } from "../helpers/isolation.js";
import { createStockedVariant } from "../helpers/stocked-variant.js";

/**
 * S7 cash box through Express (docs/archive/tasks/s7-till-close.md): start, a seller's blind count and close, a difference
 * over 5 AZN waiting for the owner, cash movements with a client key, deposit refunds by method and the hand-over
 * guard. Serial: cash sales from parallel files would change expected cash between a count and its close.
 */
const BASE = `http://localhost:${process.env.PORT || "5000"}/api`;
const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { global: { headers: { "x-store-id": "00000000-0000-4000-8000-000000000001" } }, auth: { persistSession: false } });

let session: AuthSession;

const call = (method: string, path: string, body?: unknown) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const setRole = (role: string) => db.from("users").update({ role }).eq("id", session.userId);
/** Whole notes of 100 and 1 AZN and qəpik coins that add up to the amount. */
const countsFor = (amount: number) => {
  const cents = Math.round(amount * 100);
  return { counts: { "100": Math.floor(cents / 10000), "1": Math.floor((cents % 10000) / 100), "0.01": cents % 100 } };
};
const ownerState = async () => {
  await setRole("admin");
  const res = await call("GET", "/admin/cash/box");
  expect(res.status).toBe(200);
  return res.json();
};

beforeAll(async () => {
  session = await loginTestUser(`http://localhost:${process.env.PORT || "5000"}`, generatePhone());
  await setRole("admin");
  const state = await (await call("GET", "/admin/cash/box")).json();
  if (!state.started) {
    expect((await call("POST", "/admin/cash/start", { counts: { "10": 5 } })).status).toBe(201);
  }
});

afterAll(async () => {
  if (!session) return;
  await setRole("customer");
  await cleanupTestUser(session.userId);
});

describe("S7 cash box", () => {
  it("starts once and keeps a seller's count blind", async () => {
    await setRole("admin");
    const again = await call("POST", "/admin/cash/start", { counts: { "10": 1 } });
    expect(again.status).toBe(409);
    expect((await again.json()).error).toBe("cash_box_state");
    await setRole("staff");
    const seller = await (await call("GET", "/admin/cash/box")).json();
    expect(seller.started).toBe(true);
    expect(seller).not.toHaveProperty("expected");
    expect(seller).not.toHaveProperty("totals");
    expect((await call("POST", "/admin/cash/start", { counts: {} })).status).toBe(403);
    await setRole("courier");
    expect((await call("GET", "/admin/cash/box")).status).toBe(403);
  });

  it("records a top-up once per client key and lets the owner reverse it once", async () => {
    await setRole("staff");
    const key = randomUUID();
    const body = { kind: "top_up", amount: 20, reason: "Xırda pul", person_id: session.userId, client_key: key };
    const first = await call("POST", "/admin/cash/movements", body);
    expect(first.status).toBe(201);
    const moved = await first.json();
    const replay = await (await call("POST", "/admin/cash/movements", body)).json();
    expect(replay).toMatchObject({ id: moved.id, replayed: true });
    const clash = await call("POST", "/admin/cash/movements", { ...body, amount: 21 });
    expect((await clash.json()).error).toBe("invalid_cash_movement");
    expect((await call("POST", `/admin/cash/movements/${moved.id}/reverse`, { reason: "Səhv" })).status).toBe(403);
    await setRole("admin");
    expect((await call("POST", `/admin/cash/movements/${moved.id}/reverse`, { reason: "Səhv" })).status).toBe(201);
    const twice = await call("POST", `/admin/cash/movements/${moved.id}/reverse`, { reason: "Səhv" });
    expect((await twice.json()).error).toBe("cash_movement_not_reversible");
    const list = await (await call("GET", "/admin/cash/movements")).json();
    expect(list.items.map((m: { id: string }) => m.id)).toContain(moved.id);
  });

  it("a seller's exact close stands; a close over 5 AZN waits for the owner", async () => {
    const { expected } = await ownerState();
    await setRole("staff");
    const period = (await (await call("GET", "/admin/cash/box")).json()).period_close_id;
    expect((await call("POST", "/admin/cash/counts", countsFor(Number(expected)))).status).toBe(201);
    const exact = await call("POST", "/admin/cash/closes", { period_close_id: period, kept_amount: Number(expected) });
    expect(exact.status).toBe(201);
    expect((await exact.json()).needs_owner).toBe(false);

    const next = (await (await call("GET", "/admin/cash/box")).json()).period_close_id;
    const over = Number(expected) + 10;
    const counted = await (await call("POST", "/admin/cash/counts", countsFor(over))).json();
    expect(counted.difference).toBe(10);
    const once = await call("POST", "/admin/cash/closes", { period_close_id: next, kept_amount: over });
    expect((await once.json()).error).toBe("cash_count_required");
    await call("POST", "/admin/cash/counts", countsFor(over));
    const noReason = await call("POST", "/admin/cash/closes", { period_close_id: next, kept_amount: over });
    expect((await noReason.json()).error).toBe("reason_required");
    const closed = await call("POST", "/admin/cash/closes", { period_close_id: next, kept_amount: over, reason: "Artıq pul" });
    expect(closed.status).toBe(201);
    const close = await closed.json();
    expect(close.needs_owner).toBe(true);
    expect((await call("POST", `/admin/cash/closes/${close.id}/approve`, {})).status).toBe(403);

    await setRole("admin");
    expect((await call("GET", "/admin/cash/box").then((r) => r.json())).closes_waiting).toBeGreaterThanOrEqual(1);
    const approved = await call("POST", `/admin/cash/closes/${close.id}/approve`, { note: "Yoxladım" });
    expect(approved.status).toBe(200);
    expect((await approved.json()).approved_at).toBeTruthy();
    const again = await call("POST", `/admin/cash/closes/${close.id}/approve`, {});
    expect((await again.json()).error).toBe("cash_close_not_approvable");
    const closes = await (await call("GET", "/admin/cash/closes?limit=5")).json();
    expect(closes.items[0].id).toBe(close.id);
  });

  it("pays a deposit back in cash only from a released hold, up to what was paid in cash", async () => {
    await setRole("admin");
    const variantId = await createStockedVariant(db, session.userId, 5, 30);
    const created = await call("POST", "/admin/reservations", {
      variant_id: variantId, quantity: 1, customer_name: "Depozit", customer_phone: generatePhone(),
      agreed_price: 30, paid_amount: 10, payment_method: "card",
    });
    expect(created.status).toBe(201);
    const reservationId = (await created.json()).id as string;
    const refund = (amount: number) => call("POST", "/admin/cash/movements", {
      kind: "deposit_refund", amount, reason: "Müştəri imtina etdi", person_id: session.userId, reservation_id: reservationId,
    });
    expect((await (await refund(5)).json()).error).toBe("invalid_cash_movement");
    const paid = await call("POST", `/admin/reservations/${reservationId}/payment`, { amount: 5, payment_method: "cash" });
    expect(paid.status).toBe(200);
    // An active hold can still be picked up, and pick-up credits all that was paid: no refund before a release.
    expect((await (await refund(5)).json()).error).toBe("invalid_cash_movement");
    const released = await call("POST", `/admin/reservations/${reservationId}/release`, { release_reason: "Müştəri imtina etdi" });
    expect(released.status).toBe(200);
    expect((await (await refund(6)).json()).error).toBe("invalid_cash_movement");
    expect((await refund(5)).status).toBe(201);
    expect((await (await refund(1)).json()).error).toBe("invalid_cash_movement");
  });

  it("refuses a hand-over from someone who is not a courier", async () => {
    await setRole("staff");
    const couriers = await call("GET", "/admin/couriers/cash");
    expect(couriers.status).toBe(200);
    expect(Array.isArray((await couriers.json()).items)).toBe(true);
    const res = await call("POST", "/admin/courier-handovers", {
      courier_id: session.userId, orders: [{ order_id: randomUUID(), method: "cash" }], cash_amount: 0,
    });
    expect((await res.json()).error).toBe("invalid_courier_handover");
    expect((await call("GET", "/admin/courier-handovers")).status).toBe(403);
  });
});
