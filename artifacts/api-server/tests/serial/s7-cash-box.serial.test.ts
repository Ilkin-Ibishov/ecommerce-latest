import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { loginTestUser, type AuthSession } from "../helpers/auth.js";
import { cleanupTestUser } from "../helpers/cleanup.js";
import { generatePhone } from "../helpers/isolation.js";
import { createStockedVariant } from "../helpers/stocked-variant.js";
import { serviceClient } from "../helpers/store.js";
import { readJson } from "../helpers/http.js";

/**
 * S7 cash box through Express (docs/archive/tasks/s7-till-close.md): start, a seller's blind count and close, a difference
 * over 5 AZN waiting for the owner, cash movements with a client key, deposit refunds by method and the hand-over
 * guard. Serial: cash sales from parallel files would change expected cash between a count and its close.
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
/** Whole notes of 100 and 1 AZN and qəpik coins that add up to the amount. */
const countsFor = (amount: number) => {
  const cents = Math.round(amount * 100);
  return { counts: { "100": Math.floor(cents / 10000), "1": Math.floor((cents % 10000) / 100), "0.01": cents % 100 } };
};
const ownerState = async () => {
  await setRole("admin");
  const res = await call("GET", "/admin/cash/box");
  expect(res.status).toBe(200);
  return readJson(res);
};

beforeAll(async () => {
  session = await loginTestUser(`http://localhost:${process.env.PORT || "5000"}`, generatePhone());
  await setRole("admin");
  const state = await readJson(await call("GET", "/admin/cash/box"));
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
    expect((await readJson(again)).error).toBe("cash_box_state");
    await setRole("staff");
    const seller = await readJson(await call("GET", "/admin/cash/box"));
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
    const moved = await readJson(first);
    const replay = await readJson(await call("POST", "/admin/cash/movements", body));
    expect(replay).toMatchObject({ id: moved.id, replayed: true });
    const clash = await call("POST", "/admin/cash/movements", { ...body, amount: 21 });
    expect((await readJson(clash)).error).toBe("invalid_cash_movement");
    expect((await call("POST", `/admin/cash/movements/${moved.id}/reverse`, { reason: "Səhv" })).status).toBe(403);
    await setRole("admin");
    expect((await call("POST", `/admin/cash/movements/${moved.id}/reverse`, { reason: "Səhv" })).status).toBe(201);
    const twice = await call("POST", `/admin/cash/movements/${moved.id}/reverse`, { reason: "Səhv" });
    expect((await readJson(twice)).error).toBe("cash_movement_not_reversible");
    const list = await readJson<{ items: Array<{ id: string }> }>(await call("GET", "/admin/cash/movements"));
    expect(list.items.map((m: { id: string }) => m.id)).toContain(moved.id);
  });

  it("a seller's exact close stands; a close over 5 AZN waits for the owner", async () => {
    const { expected } = await ownerState();
    await setRole("staff");
    const period = (await readJson(await call("GET", "/admin/cash/box"))).period_close_id;
    expect((await call("POST", "/admin/cash/counts", countsFor(Number(expected)))).status).toBe(201);
    const exact = await call("POST", "/admin/cash/closes", { period_close_id: period, kept_amount: Number(expected) });
    expect(exact.status).toBe(201);
    expect((await readJson(exact)).needs_owner).toBe(false);

    const next = (await readJson(await call("GET", "/admin/cash/box"))).period_close_id;
    const over = Number(expected) + 10;
    const counted = await readJson(await call("POST", "/admin/cash/counts", countsFor(over)));
    expect(counted.difference).toBe(10);
    const once = await call("POST", "/admin/cash/closes", { period_close_id: next, kept_amount: over });
    expect((await readJson(once)).error).toBe("cash_count_required");
    await call("POST", "/admin/cash/counts", countsFor(over));
    const noReason = await call("POST", "/admin/cash/closes", { period_close_id: next, kept_amount: over });
    expect((await readJson(noReason)).error).toBe("reason_required");
    const closed = await call("POST", "/admin/cash/closes", { period_close_id: next, kept_amount: over, reason: "Artıq pul" });
    expect(closed.status).toBe(201);
    const close = await readJson(closed);
    expect(close.needs_owner).toBe(true);
    expect((await call("POST", `/admin/cash/closes/${close.id}/approve`, {})).status).toBe(403);

    await setRole("admin");
    expect((await call("GET", "/admin/cash/box").then((r) => readJson(r))).closes_waiting).toBeGreaterThanOrEqual(1);
    const approved = await call("POST", `/admin/cash/closes/${close.id}/approve`, { note: "Yoxladım" });
    expect(approved.status).toBe(200);
    expect((await readJson(approved)).approved_at).toBeTruthy();
    const again = await call("POST", `/admin/cash/closes/${close.id}/approve`, {});
    expect((await readJson(again)).error).toBe("cash_close_not_approvable");
    const closes = await readJson<{ items: Array<{ id: string }> }>(await call("GET", "/admin/cash/closes?limit=5"));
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
    const reservationId = (await readJson(created)).id as string;
    const refund = (amount: number) => call("POST", "/admin/cash/movements", {
      kind: "deposit_refund", amount, reason: "Müştəri imtina etdi", person_id: session.userId, reservation_id: reservationId,
    });
    expect((await readJson(await refund(5))).error).toBe("invalid_cash_movement");
    const paid = await call("POST", `/admin/reservations/${reservationId}/payment`, { amount: 5, payment_method: "cash" });
    expect(paid.status).toBe(200);
    // An active hold can still be picked up, and pick-up credits all that was paid: no refund before a release.
    expect((await readJson(await refund(5))).error).toBe("invalid_cash_movement");
    const released = await call("POST", `/admin/reservations/${reservationId}/release`, { release_reason: "Müştəri imtina etdi" });
    expect(released.status).toBe(200);
    expect((await readJson(await refund(6))).error).toBe("invalid_cash_movement");
    expect((await refund(5)).status).toBe(201);
    expect((await readJson(await refund(1))).error).toBe("invalid_cash_movement");
  });

  it("refuses a hand-over from someone who is not a courier", async () => {
    await setRole("staff");
    const couriers = await call("GET", "/admin/couriers/cash");
    expect(couriers.status).toBe(200);
    expect(Array.isArray((await readJson(couriers)).items)).toBe(true);
    const res = await call("POST", "/admin/courier-handovers", {
      courier_id: session.userId, orders: [{ order_id: randomUUID(), method: "cash" }], cash_amount: 0,
    });
    expect((await readJson(res)).error).toBe("invalid_courier_handover");
    expect((await call("GET", "/admin/courier-handovers")).status).toBe(403);
  });
});
