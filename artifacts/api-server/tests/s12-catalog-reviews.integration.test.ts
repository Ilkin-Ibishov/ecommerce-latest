import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";

/**
 * S12 storefront reads and review rules over HTTP (docs/tasks/s12-catalog-backend.md).
 * Categories: a main category lists its subcategories' products, hidden ones are 404, an old link answers 301.
 * Reviews: only after a delivered order with the product, one per customer per product, held until approved.
 */
const BASE = `http://localhost:${process.env.PORT || "5000"}/api`;
const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false },
  global: { headers: { "x-store-id": "00000000-0000-4000-8000-000000000001" } },
});
const run = randomUUID().slice(0, 8);
const slug = (s: string) => `s12-${s}-${run}`;
const ids = { main: randomUUID(), sub: randomUUID(), hidden: randomUUID(), hiddenSub: randomUUID(), p1: randomUUID(), p2: randomUUID(), p3: randomUUID(), order: randomUUID() };
let session: AuthSession;

const get = (path: string, init: RequestInit = {}) => fetch(`${BASE}${path}`, init);
const authed = (path: string, init: RequestInit = {}) =>
  fetch(`${BASE}${path}`, { ...init, headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.accessToken}`, ...(init.headers ?? {}) } });

beforeAll(async () => {
  const cats = await db.from("categories").insert([
    { id: ids.main, slug: slug("main"), is_active: true, previous_slugs: [slug("old")] },
    { id: ids.hidden, slug: slug("hidden"), is_active: false, previous_slugs: [] },
  ]);
  expect(cats.error).toBeNull();
  const subs = await db.from("categories").insert([
    { id: ids.sub, slug: slug("sub"), parent_id: ids.main },
    { id: ids.hiddenSub, slug: slug("hidden-sub"), parent_id: ids.hidden },
  ]);
  expect(subs.error).toBeNull();
  const products = await db.from("products").insert([
    { id: ids.p1, slug: slug("p1"), price: 5 },
    { id: ids.p2, slug: slug("p2"), price: 7 },
    { id: ids.p3, slug: slug("p3"), price: 0 },
  ]);
  expect(products.error).toBeNull();
  const links = await db.from("product_categories").insert([
    { product_id: ids.p1, category_id: ids.main },
    { product_id: ids.p2, category_id: ids.sub },
    { product_id: ids.p3, category_id: ids.main },
  ]);
  expect(links.error).toBeNull();
  session = await loginTestUser(`http://localhost:${process.env.PORT || "5000"}`, generatePhone());
});

afterAll(async () => {
  await db.from("comments").delete().in("product_id", [ids.p1, ids.p2, ids.p3]);
  if (session) await cleanupTestUser(session.userId);
  await db.from("product_categories").delete().in("product_id", [ids.p1, ids.p2, ids.p3]);
  await db.from("products").delete().in("id", [ids.p1, ids.p2, ids.p3]);
  await db.from("categories").delete().in("id", [ids.sub, ids.hiddenSub]);
  await db.from("categories").delete().in("id", [ids.main, ids.hidden]);
});

describe("S12 category pages", () => {
  it("a main category lists its own and its subcategories' visible products, with subcategory counts", async () => {
    const res = await get(`/categories/${slug("main")}/products`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { total: number; products: { id: string }[]; subcategories: { slug: string; product_count: number }[] };
    expect(body.total).toBe(2);
    expect(body.products.map((p) => p.id).sort()).toEqual([ids.p1, ids.p2].sort());
    expect(body.subcategories).toEqual([expect.objectContaining({ slug: slug("sub"), product_count: 1 })]);
  });

  it("sub narrows the page to one subcategory", async () => {
    const body = (await (await get(`/categories/${slug("main")}/products?sub=${slug("sub")}`)).json()) as { total: number; category: { product_count: number } };
    expect(body.total).toBe(1);
    // S12d: the "Hamısı" chip keeps the whole category's count while a subcategory is chosen.
    expect(body.category.product_count).toBe(2);
    expect((await get(`/categories/${slug("main")}/products?sub=nope-${run}`)).status).toBe(404);
  });

  it("a hidden category and a subcategory of a hidden main category do not open", async () => {
    expect((await get(`/categories/${slug("hidden")}/products`)).status).toBe(404);
    expect((await get(`/categories/${slug("hidden-sub")}/products`)).status).toBe(404);
  });

  it("an old link answers 301 to the live one", async () => {
    const res = await get(`/categories/${slug("old")}/products?page=1`, { redirect: "manual" });
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe(`/api/categories/${slug("main")}/products?page=1`);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("the list leaves hidden categories out and counts a main category with its subcategories", async () => {
    const list = (await (await get("/categories")).json()) as { slug: string; product_count: number }[];
    const bySlug = new Map(list.map((c) => [c.slug, c.product_count]));
    expect(bySlug.get(slug("main"))).toBe(2);
    expect(bySlug.get(slug("sub"))).toBe(1);
    expect(bySlug.has(slug("hidden"))).toBe(false);
    expect(bySlug.has(slug("hidden-sub"))).toBe(false);
  });
});

describe("S12 reviews", () => {
  it("a customer without a delivered order cannot review", async () => {
    expect(await (await authed(`/products/${ids.p1}/comments/eligibility`)).json()).toEqual({ status: "no_delivered_order" });
    const res = await authed(`/products/${ids.p1}/comments`, { method: "POST", body: JSON.stringify({ content: "Good", rating: 5 }) });
    expect(res.status).toBe(403);
  });

  it("after a delivered order the review is held, and a second one is refused", async () => {
    const order = await db.from("orders").insert({
      id: ids.order, user_id: session.userId, customer_name: "S12", customer_phone: session.phone, delivery_address: "Baku",
      status: "delivered", subtotal_azn: 5, discount_azn: 0, delivery_fee_azn: 0, total_azn: 5,
    });
    expect(order.error).toBeNull();
    const item = await db.from("order_items").insert({
      order_id: ids.order, product_id: ids.p1, product_title_snapshot: "P1", product_price_snapshot: 5, quantity: 1, line_total: 5,
    });
    expect(item.error).toBeNull();

    const created = await authed(`/products/${ids.p1}/comments`, { method: "POST", body: JSON.stringify({ content: "Good", rating: 5 }) });
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ pending: true });
    const again = await authed(`/products/${ids.p1}/comments`, { method: "POST", body: JSON.stringify({ content: "Again" }) });
    expect(again.status).toBe(409);
    expect(await (await authed(`/products/${ids.p1}/comments/eligibility`)).json()).toEqual({ status: "already_reviewed" });
    expect(await (await get(`/products/${ids.p1}/comments`)).json()).toEqual([]);
  });

  it("S12c: a seller lists the waiting review with its product and finds it by its text", async () => {
    const seller = await loginTestUser(`http://localhost:${process.env.PORT || "5000"}`, generatePhone());
    try {
      expect((await db.from("users").update({ role: "staff" }).eq("id", seller.userId)).error).toBeNull();
      const list = (q: string) => fetch(`${BASE}/admin/comments?status=pending&q=${encodeURIComponent(q)}`, {
        headers: { Authorization: `Bearer ${seller.accessToken}` },
      });
      const found = await list("goo");
      expect(found.status).toBe(200);
      const body = (await found.json()) as { items: Array<Record<string, unknown>>; total: number };
      const mine = body.items.find((c) => c.product_id === ids.p1);
      expect(mine).toMatchObject({ content: "Good", rating: 5, products: { slug: slug("p1") } });
      expect(mine).toHaveProperty("users");
      const none = (await (await list(`no-such-text-${run}`)).json()) as { items: unknown[]; total: number };
      expect(none).toEqual({ items: [], total: 0 });
    } finally {
      await cleanupTestUser(seller.userId);
    }
  });

  it("an unknown product is a 404", async () => {
    const res = await authed(`/products/${randomUUID()}/comments`, { method: "POST", body: JSON.stringify({ content: "x" }) });
    expect(res.status).toBe(404);
  });
});
