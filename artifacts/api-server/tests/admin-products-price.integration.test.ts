import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { createTestStore, loginStoreAdmin, type TestStore } from "./helpers/test-store.js";

const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;

let store: TestStore;
let adminSession: AuthSession;
const createdProductIds: string[] = [];

/** An admin products call in the test store, answering the status and the JSON body. */
async function send(method: "POST" | "PATCH", path: string, body: unknown) {
  const res = await fetch(`${ORIGIN}/api/admin/products${path}`, {
    method,
    headers: { ...store.headers, "Content-Type": "application/json", Authorization: `Bearer ${adminSession.accessToken}` },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as { id?: string; error?: unknown } };
}

beforeAll(async () => {
  store = await createTestStore("product-price");
  adminSession = await loginStoreAdmin(ORIGIN, store);
});

afterAll(async () => {
  if (createdProductIds.length > 0) await store.db.from("products").delete().in("id", createdProductIds);
  if (adminSession) await cleanupTestUser(adminSession.userId);
  await store?.remove();
});

describe("SF-02/AD-01 Admin product price validation integration", () => {
  it("POST /api/admin/products rejects price <= 0 and original_price <= 0 with 400 { error }", async () => {
    const slugBase = `price-val-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    for (const payload of [
      { slug: `${slugBase}-0`, price: 0 },
      { slug: `${slugBase}--10`, price: -10 },
      { slug: `${slugBase}-orig0`, price: 10, original_price: 0 },
    ]) {
      const res = await send("POST", "", payload);
      expect(res.status).toBe(400);
      expect(typeof res.body.error).toBe("string");
    }
  });

  it("PATCH /api/admin/products/:id rejects price <= 0 and original_price <= 0 with 400 { error }", async () => {
    const slug = `price-upd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const created = await send("POST", "", { slug, price: 25, cost_price: 10 });
    expect(created.status).toBe(201);
    const id = created.body.id!;
    createdProductIds.push(id);

    for (const payload of [
      { slug, price: 0 },
      { slug, price: -5 },
      { slug, price: 25, original_price: 0 },
      { slug, price: 25, original_price: -1 },
    ]) {
      const res = await send("PATCH", `/${id}`, payload);
      expect(res.status).toBe(400);
      expect(typeof res.body.error).toBe("string");
    }
  });
});
