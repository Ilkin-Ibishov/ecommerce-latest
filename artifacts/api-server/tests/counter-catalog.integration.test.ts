import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { createTestStore, loginStoreAdmin, type TestStore } from "./helpers/test-store.js";

/**
 * TILL-1: the till's left menu and its lists through Express and the database, in a store of this file's own. Which
 * categories and products in detail: supabase/tests/counter_catalog.test.sql. Here: the route answers this store's
 * catalogue and nothing of another store's. Needs the API server (CI integration-e2e).
 */
const ORIGIN = `http://localhost:${process.env.PORT || "5000"}`;

type Catalog = {
  categories: Array<{ id: string; title: string }>;
  products: Array<{ product_id: string; title: string; price_min: number; price_max: number; available: number | null; variant_count: number; category_ids: string[] }>;
};

let store: TestStore;
let session: AuthSession;
const productIds: string[] = [];
let mainId = "";
let emptyId = "";

async function admin(method: "GET" | "POST", path: string, body?: unknown) {
  const res = await fetch(`${ORIGIN}/api/admin${path}`, {
    method,
    headers: { ...store.headers, "Content-Type": "application/json", Authorization: `Bearer ${session.accessToken}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Catalog & { id?: string } };
}

beforeAll(async () => {
  store = await createTestStore("till-catalog");
  session = await loginStoreAdmin(ORIGIN, store);
  const tag = store.id.slice(0, 8);
  for (const [i, price] of [12.5, 20].entries()) {
    const created = await admin("POST", "/products", { slug: `till-cat-${tag}-${i}`, price, cost_price: 5 });
    expect(created.status).toBe(201);
    productIds.push(created.body.id!);
  }
  const cats = await store.db.from("categories").insert([
    { slug: `till-main-${tag}`, position: 1 },
    { slug: `till-empty-${tag}`, position: 2 },
  ]).select("id, slug");
  if (cats.error) throw new Error(`categories: ${cats.error.message}`);
  mainId = cats.data.find((c) => c.slug.startsWith("till-main"))!.id;
  emptyId = cats.data.find((c) => c.slug.startsWith("till-empty"))!.id;
  const sub = await store.db.from("categories").insert({ slug: `till-sub-${tag}`, parent_id: mainId }).select("id").single();
  if (sub.error) throw new Error(`subcategory: ${sub.error.message}`);
  const link = await store.db.from("product_categories").insert({ product_id: productIds[0], category_id: sub.data.id });
  if (link.error) throw new Error(`product_categories: ${link.error.message}`);
});

afterAll(async () => {
  if (store) {
    await store.db.from("product_categories").delete().eq("store_id", store.id);
    if (productIds.length) await store.db.from("products").delete().in("id", productIds);
    await store.db.from("categories").delete().eq("store_id", store.id).not("parent_id", "is", null);
    await store.db.from("categories").delete().eq("store_id", store.id);
  }
  if (session) await cleanupTestUser(session.userId);
  await store?.remove();
});

describe("GET /api/admin/counter/catalog (TILL-1)", () => {
  it("answers this store's menu and sellable products, and only them", async () => {
    const res = await admin("GET", "/counter/catalog");
    expect(res.status).toBe(200);
    expect(res.body.categories.map((c) => c.id)).toEqual([mainId]);
    expect(res.body.categories.map((c) => c.id)).not.toContain(emptyId);
    expect(res.body.products.map((p) => p.product_id).sort()).toEqual([...productIds].sort());

    const inSub = res.body.products.find((p) => p.product_id === productIds[0])!;
    expect(inSub.category_ids).toEqual([mainId]);
    expect(inSub.price_min).toBe(12.5);
    expect(Object.keys(inSub).sort()).toEqual(["available", "category_ids", "price_max", "price_min", "product_id", "title", "variant_count"]);
    expect(res.body.products.find((p) => p.product_id === productIds[1])!.category_ids).toEqual([]);
  });

  it("needs a signed-in team member", async () => {
    const res = await fetch(`${ORIGIN}/api/admin/counter/catalog`, { headers: store.headers });
    expect(res.status).toBe(401);
  });
});
