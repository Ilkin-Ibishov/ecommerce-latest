import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { createStockedVariant } from "./helpers/stocked-variant.js";

/**
 * S2 roles through Express (docs/tasks/s2-roles.md, criteria 5, 8 and 11). Needs the API server (CI integration-e2e).
 * - A seller's answers carry no cost, margin, profit or capital key, at any depth.
 * - A courier gets 403 from owner routes and from seller routes.
 * - A seller sees only their own till sales; the owner sees every sale.
 */
const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;
const BASE = `${ORIGIN}/api`;
const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  global: { headers: { "x-store-id": "00000000-0000-4000-8000-000000000001" } },
  auth: { persistSession: false },
});

const COST_KEY = /cost|margin|profit|capital/i;

let owner: AuthSession;
let seller: AuthSession;
let otherSeller: AuthSession;
let courier: AuthSession;
let variantId: string;

const call = (session: AuthSession, method: string, path: string, body?: unknown) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

// Test fixtures set roles with the service role, as the other integration tests do.
const setRole = async (session: AuthSession, role: string) => {
  const { error } = await db.from("users").update({ role }).eq("id", session.userId);
  if (error) throw new Error(`set role ${role}: ${error.message}`);
};

function costKeys(value: unknown, path = "$"): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => costKeys(v, `${path}[${i}]`));
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => [
      ...(COST_KEY.test(k) ? [`${path}.${k}`] : []),
      ...costKeys(v, `${path}.${k}`),
    ]);
  }
  return [];
}

async function postSale(session: AuthSession): Promise<{ id: string; sale_number: number }> {
  const id = randomUUID();
  const res = await call(session, "POST", "/admin/counter/sales", {
    id, sold_at: new Date().toISOString(), payment_method: "cash", displayed_total: 10,
    lines: [{ variant_id: variantId, quantity: 1, charged_unit_price: 10 }],
  });
  expect(res.status).toBe(201);
  const body = (await res.json()) as { sale_number: number };
  return { id, sale_number: body.sale_number };
}

beforeAll(async () => {
  [owner, seller, otherSeller, courier] = await Promise.all(
    [0, 1, 2, 3].map(() => loginTestUser(ORIGIN, generatePhone())),
  );
  await setRole(owner, "admin");
  await setRole(seller, "staff");
  await setRole(otherSeller, "staff");
  await setRole(courier, "courier");
  variantId = await createStockedVariant(db, owner.userId, 20, 10);
});

afterAll(async () => {
  // Ledger rows keep these users referenced, so they may survive cleanup: never leave them staff.
  for (const s of [owner, seller, otherSeller, courier]) {
    if (!s) continue;
    await db.from("users").update({ role: "customer" }).eq("id", s.userId);
    await cleanupTestUser(s.userId);
  }
});

describe("S2 roles", () => {
  it("a seller reads receipts, variants, movements, dead stock and till sales with no cost key", async () => {
    const created = await call(seller, "POST", "/admin/receipts", { note: "S2 cost check" });
    expect(created.status).toBe(201);
    const receipt = (await created.json()) as { id: string };
    // The owner sets a cost on the line, so there is a cost to leak.
    const line = await call(owner, "POST", `/admin/receipts/${receipt.id}/lines`, {
      variant_id: variantId, quantity: 1, unit_cost: 4,
    });
    expect(line.status).toBe(201);
    const sellerLine = await call(seller, "POST", `/admin/receipts/${receipt.id}/lines`, {
      variant_id: variantId, quantity: 2,
    });
    expect(sellerLine.status).toBe(201);
    await postSale(seller);

    const { data: variant } = await db.from("product_variants").select("product_id").eq("id", variantId).single();
    const reads: Array<[string, unknown]> = [["POST line", await sellerLine.json()]];
    for (const path of [
      "/admin/receipts",
      `/admin/receipts/${receipt.id}`,
      `/admin/products/${variant!.product_id}/variants`,
      `/admin/variants/${variantId}/movements`,
      "/admin/inventory/signals/dead-stock",
      "/admin/counter/sales",
    ]) {
      const res = await call(seller, "GET", path);
      expect(res.status, path).toBe(200);
      reads.push([path, await res.json()]);
    }
    expect(reads.flatMap(([path, body]) => costKeys(body).map((k) => `${path} ${k}`))).toEqual([]);

    // Control: the owner's receipt detail does carry the cost.
    const ownerView = await (await call(owner, "GET", `/admin/receipts/${receipt.id}`)).json();
    expect(costKeys(ownerView).length).toBeGreaterThan(0);
  });

  it("a courier gets 403 from owner routes and seller routes", async () => {
    for (const [method, path] of [
      ["GET", "/admin/users"],
      ["GET", "/admin/dashboard/summary"],
      ["GET", "/admin/receipts"],
      ["GET", "/admin/counter/bundles"],
      ["GET", "/admin/counter/sales"],
      ["GET", "/admin/inbox/count"],
      ["GET", "/inventory/scan/0000000000000"],
    ]) {
      expect((await call(courier, method, path)).status, `${method} ${path}`).toBe(403);
    }
  });

  it("a seller sees only their own till sales; the owner sees all", async () => {
    const mine = await postSale(seller);
    const theirs = await postSale(otherSeller);

    const list = (await (await call(seller, "GET", "/admin/counter/sales?limit=100")).json()) as { items: Array<{ id: string }> };
    const ids = list.items.map((s) => s.id);
    expect(ids).toContain(mine.id);
    expect(ids).not.toContain(theirs.id);
    expect((await call(seller, "GET", `/admin/counter/sales?q=${theirs.sale_number}`)).status).toBe(200);
    const searched = (await (await call(seller, "GET", `/admin/counter/sales?q=${theirs.sale_number}`)).json()) as { items: unknown[] };
    expect(searched.items).toEqual([]);
    expect((await call(seller, "GET", `/admin/counter/sales/${mine.id}`)).status).toBe(200);
    expect((await call(seller, "GET", `/admin/counter/sales/${theirs.id}`)).status).toBe(404);

    expect((await call(owner, "GET", `/admin/counter/sales/${theirs.id}`)).status).toBe(200);
    const ownerSearch = (await (await call(owner, "GET", `/admin/counter/sales?q=${theirs.sale_number}`)).json()) as { items: Array<{ id: string }> };
    expect(ownerSearch.items.map((s) => s.id)).toEqual([theirs.id]);
  });

  it("the owner adds a courier by phone and cannot add a second owner", async () => {
    const res = await call(owner, "POST", "/admin/users", { phone: generatePhone(), full_name: "S2 Courier", role: "courier" });
    expect(res.status).toBe(201);
    const { user } = (await res.json()) as { user: { id: string; role: string } };
    expect(user.role).toBe("courier");
    expect((await call(owner, "PATCH", `/admin/users/${user.id}/role`, { role: "admin" })).status).toBe(400);
    expect((await call(owner, "PATCH", `/admin/users/${user.id}/role`, { role: "staff" })).status).toBe(200);
    await db.from("users").update({ role: "customer" }).eq("id", user.id);
    await cleanupTestUser(user.id);
  });
});
