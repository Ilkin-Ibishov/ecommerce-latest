import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { createStockedVariant } from "./helpers/stocked-variant.js";
import { serviceClient } from "./helpers/store.js";

/**
 * Goods receipts through Express, the real functions and the real roles. Needs the API server (CI integration-e2e).
 * - Numbers run in sequence.
 * - The list adds up lines, units and the amount.
 * - A reversed receipt says why and gives one new draft; a seller can make it and reads no cost.
 */
const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;
const db = serviceClient();

let owner: AuthSession;
let seller: AuthSession;
let variantId: string;

type Row = Record<string, unknown> & { id: string; receipt_number: string };
type Detail = Row & { lines: Array<{ quantity: number; unit_cost?: number | null }> };

async function call<T = Row>(session: AuthSession, method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  const res = await fetch(`${ORIGIN}/api${path}`, {
    method,
    headers: { Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as T };
}

const setRole = async (session: AuthSession, role: string) => {
  const { error } = await db.from("users").update({ role }).eq("id", session.userId);
  if (error) throw new Error(`set role ${role}: ${error.message}`);
};
const draft = async (body: Record<string, unknown> = {}) => (await call(owner, "POST", "/admin/receipts", body)).body;
const enter = (receipt: string, quantity: number, unit_cost: number, sort_order: number) =>
  call(owner, "POST", `/admin/receipts/${receipt}/lines`, { variant_id: variantId, quantity, unit_cost, sort_order, entry_id: randomUUID() });
const read = async (session: AuthSession, receipt: string) => (await call<Detail>(session, "GET", `/admin/receipts/${receipt}`)).body;

beforeAll(async () => {
  [owner, seller] = await Promise.all([0, 1].map(() => loginTestUser(ORIGIN, generatePhone())));
  await setRole(owner, "admin");
  await setRole(seller, "staff");
  variantId = await createStockedVariant(db, owner.userId, 5, 10);
});

afterAll(async () => {
  for (const s of [owner, seller]) {
    if (!s) continue;
    await db.from("users").update({ role: "customer" }).eq("id", s.userId);
    await cleanupTestUser(s.userId);
  }
});

describe("goods receipt numbers, list and new draft", () => {
  it("gives numbers that go up", async () => {
    const [a, b] = [await draft(), await draft()];
    expect(a.receipt_number).toMatch(/^GR-\d{4}-\d{4,}$/);
    const n = (r: Row) => Number(r.receipt_number.split("-")[2]);
    expect(n(b)).toBeGreaterThan(n(a));
  });

  it("the list has lines, units and the amount, and no cost for a seller", async () => {
    const reference_note = `INV-${randomUUID().slice(0, 8)}`;
    const receipt = await draft({ reference_note, additional_costs: 10 });
    await enter(receipt.id, 1, 15.5, 1);
    await enter(receipt.id, 2, 30, 2);
    const find = async (session: AuthSession) =>
      (await call<{ items: Row[] }>(session, "GET", `/admin/receipts?q=${reference_note}`)).body.items;
    expect(await find(owner)).toMatchObject([{ id: receipt.id, reference_note, line_count: 2, total_quantity: 3, total_cost: 85.5 }]);
    const seen = await find(seller);
    expect(seen).toMatchObject([{ line_count: 2, total_quantity: 3 }]);
    expect(JSON.stringify(seen)).not.toMatch(/cost/i);
  });

  it("a reversed receipt says why and gives one new draft, also to a seller", async () => {
    const first = await draft({ reference_note: "INV-7", note: "dock", additional_costs: 2 });
    await enter(first.id, 1, 6, 1);
    await enter(first.id, 3, 7, 2);
    expect((await call(seller, "POST", `/admin/receipts/${first.id}/copy`)).status).toBe(409);
    expect((await call(owner, "POST", `/admin/receipts/${first.id}/post`)).status).toBe(200);
    expect((await call(seller, "POST", `/admin/receipts/${first.id}/copy`)).status).toBe(409);
    expect((await call(owner, "POST", `/admin/receipts/${first.id}/reverse`, { reason: "Qiymət: səhv" })).status).toBe(200);
    expect(await read(owner, first.id)).toMatchObject({ status: "reversed", reversal_reason: "Qiymət: səhv", copy: null });

    const made = await call<Row & { created: boolean }>(seller, "POST", `/admin/receipts/${first.id}/copy`);
    expect(made).toMatchObject({ status: 201, body: { created: true } });
    expect(await call(owner, "POST", `/admin/receipts/${first.id}/copy`)).toMatchObject({ status: 200, body: { id: made.body.id, created: false } });
    expect(JSON.stringify([made.body, await read(seller, made.body.id)])).not.toMatch(/cost/i);

    const copy = await read(owner, made.body.id);
    expect(copy).toMatchObject({
      status: "draft", reference_note: "INV-7", note: "dock", additional_costs: 2,
      copied_from: { id: first.id, receipt_number: first.receipt_number },
    });
    expect(copy.lines.map((l) => [l.quantity, l.unit_cost])).toEqual([[1, 6], [3, 7]]);
    expect(await read(owner, first.id)).toMatchObject({ copy: { id: made.body.id, receipt_number: made.body.receipt_number } });
    expect((await call(owner, "POST", `/admin/receipts/${randomUUID()}/copy`)).status).toBe(404);
  });
});
