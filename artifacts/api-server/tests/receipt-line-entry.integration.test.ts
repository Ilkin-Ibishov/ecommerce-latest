import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { createStockedVariant } from "./helpers/stocked-variant.js";
import { serviceClient } from "./helpers/store.js";

/**
 * Goods receipt lines through Express, the real functions and the real roles. Needs the API server (CI integration-e2e).
 * - The same product at the same cost grows its line; a repeated request changes nothing.
 * - A seller's typed cost never joins, and no answer to a seller holds a cost.
 */
const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;
const db = serviceClient();

let owner: AuthSession;
let seller: AuthSession;
let variantId: string;

type Line = { id: string; quantity: number; unit_cost?: number | null; previous_quantity: number | null; repeated: boolean };
type Receipt = { lines: Array<Record<string, unknown> & Line>; posted_by_name?: string | null; posted_at?: string | null };

async function call<T>(session: AuthSession, method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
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
const draft = async () => (await call<{ id: string }>(owner, "POST", "/admin/receipts", { note: "line entry" })).body.id;
const enter = (session: AuthSession, receipt: string, unit_cost?: number, entry_id: string = randomUUID()) =>
  call<Line>(session, "POST", `/admin/receipts/${receipt}/lines`, { variant_id: variantId, quantity: 1, unit_cost, entry_id });
const read = async (session: AuthSession, receipt: string) => (await call<Receipt>(session, "GET", `/admin/receipts/${receipt}`)).body;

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

describe("goods receipt line entry", () => {
  it("grows the line of the same cost, once per entry", async () => {
    const receipt = await draft();
    const first = await enter(owner, receipt, 4);
    expect(first).toMatchObject({ status: 201, body: { quantity: 1, previous_quantity: null, repeated: false, unit_cost: 4 } });
    const again = randomUUID();
    expect((await enter(owner, receipt, 4, again)).body).toMatchObject({ id: first.body.id, quantity: 2, previous_quantity: 1 });
    expect((await enter(owner, receipt, 4, again)).body).toMatchObject({ id: first.body.id, quantity: 2, repeated: true });
    expect((await enter(owner, receipt, 5)).body.previous_quantity).toBeNull();
    expect((await read(owner, receipt)).lines.map((l) => [l.quantity, l.unit_cost]).sort()).toEqual([[1, 5], [2, 4]]);
  });

  it("a seller's cost makes its own line, a seller's scan joins, and neither answer holds a cost", async () => {
    const receipt = await draft();
    await enter(owner, receipt, 4);
    const scan = await enter(seller, receipt);
    expect(scan.body).toMatchObject({ quantity: 2, previous_quantity: 1 });
    const typed = await enter(seller, receipt, 4);
    expect(typed.body.previous_quantity).toBeNull();
    expect(JSON.stringify([scan.body, typed.body, await read(seller, receipt)])).not.toMatch(/cost/i);
  });

  it("a confirmed receipt shows who confirmed it and its final costs, and becomes the last purchase", async () => {
    const receipt = await draft();
    await enter(owner, receipt, 6);
    await call(owner, "PATCH", `/admin/receipts/${receipt}`, { additional_costs: 2 });
    expect((await call(owner, "POST", `/admin/receipts/${receipt}/post`)).status).toBe(200);
    const posted = await read(owner, receipt);
    expect(posted.posted_at).toBeTruthy();
    expect(posted).toHaveProperty("posted_by_name");
    expect(posted.lines[0]).toMatchObject({ unit_cost: 6, landed_unit_cost: 8 });
    expect((await enter(owner, receipt, 6)).status).toBe(409);

    const next = await draft();
    await enter(owner, next);
    expect((await read(owner, next)).lines[0]).toMatchObject({ last_unit_cost: 6, unit_cost: null, sale_price: expect.any(Number) });
  });
});
