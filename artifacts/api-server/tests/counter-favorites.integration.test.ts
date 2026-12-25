import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { createStockedVariant } from "./helpers/stocked-variant.js";
import { serviceClient } from "./helpers/store.js";
import { readJson } from "./helpers/http.js";

/**
 * #578 the till's favourites through Express and the database: the owner edits one list of at most 5 products, a seller
 * only reads it, and a favourite's lookup answers like a scan. This is the only file that writes the first store's
 * list; it empties it before and after. Needs the API server (CI integration-e2e).
 */
const BASE = `http://localhost:${process.env.PORT || "5000"}/api/admin/counter`;
const MISSING = "00000000-0000-4000-8000-00000057dead";
const db = serviceClient();
type Favorite = { product_id: string; title: string; price_min: number; price_max: number };
/** Every favourites and lookup answer: a list, and on a refusal its error. */
type Answer = { items: Array<Favorite & Record<string, unknown>>; matched_by?: string; error?: string };

let session: AuthSession;
let products: string[] = [];

const call = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await readJson<Answer>(res) };
};
const add = (product_id: string) => call("POST", "/favorites", { product_id });
const ids = (r: { body: { items: Favorite[] } }) => r.body.items.map((i) => i.product_id);
const setRole = async (role: string) => {
  const { error } = await db.from("users").update({ role }).eq("id", session.userId);
  expect(error).toBeNull();
};
const emptyList = async () => {
  const { error } = await db.from("counter_favorites").delete().not("product_id", "is", null);
  if (error) throw new Error(`counter_favorites: ${error.message}`);
};

beforeAll(async () => {
  session = await loginTestUser(`http://localhost:${process.env.PORT || "5000"}`, generatePhone());
  const variants: string[] = [];
  for (let i = 0; i < 6; i++) variants.push(await createStockedVariant(db, session.userId, 0, 10 + i));
  const { data, error } = await db.from("product_variants").select("id, product_id").in("id", variants);
  if (error) throw new Error(`product_variants: ${error.message}`);
  products = variants.map((v) => data!.find((r) => r.id === v)!.product_id);
  await emptyList();
});

afterAll(async () => {
  if (!session) return;
  await emptyList();
  await setRole("customer"); // the audit rows keep this user referenced, so it may survive cleanup
  await cleanupTestUser(session.userId);
});

describe("the till's favourites (#578)", () => {
  it("the owner fills, corrects and reads one list; a sixth product is refused", async () => {
    await setRole("admin");
    for (const p of products.slice(0, 5)) expect((await add(p)).status).toBe(200);
    expect(ids(await call("GET", "/favorites"))).toEqual(products.slice(0, 5));

    const sixth = await add(products[5]);
    expect(sixth).toMatchObject({ status: 409, body: { error: "favorites_full" } });
    const again = await add(products[0]);
    expect(again.status).toBe(200);
    expect(ids(again)).toEqual(products.slice(0, 5));

    // Taken out and added again goes last.
    expect(ids(await call("DELETE", `/favorites/${products[0]}`))).toEqual(products.slice(1, 5));
    expect((await call("DELETE", `/favorites/${products[0]}`)).status).toBe(200);
    expect(ids(await add(products[0]))).toEqual([...products.slice(1, 5), products[0]]);
    expect((await call("DELETE", `/favorites/${products[1]}`)).status).toBe(200);
    expect((await add(MISSING)).status).toBe(404);

    // The audit row is written after the answer, so wait for it. The repeated remove and the refused adds left none.
    const actions = async () => {
      const { data } = await db.from("audit_log").select("action").eq("actor_id", session.userId).eq("entity_id", products[0]);
      return (data ?? []).map((r) => r.action).sort();
    };
    await expect.poll(actions, { timeout: 5000 }).toEqual(["add_counter_favorite", "add_counter_favorite", "remove_counter_favorite"]);
  });

  it("a seller reads the list and may not change it; a shopper reads nothing", async () => {
    await emptyList();
    await setRole("admin");
    expect((await add(products[2])).status).toBe(200);
    await setRole("staff");
    expect(ids(await call("GET", "/favorites"))).toEqual([products[2]]);
    expect((await add(products[3])).status).toBe(403);
    expect((await call("DELETE", `/favorites/${products[2]}`)).status).toBe(403);
    await setRole("customer");
    expect((await call("GET", "/favorites")).status).toBe(403);
  });

  it("a second variant makes a price range, and the lookup by product gives both variants in order", async () => {
    await emptyList();
    await setRole("admin");
    const { data: second, error } = await db.from("product_variants")
      .insert({ product_id: products[4], sku: `FAV-${products[4].slice(0, 8)}`, price: 25, sort_order: -1 }).select("id").single();
    expect(error).toBeNull();
    const added = await add(products[4]);
    expect(added.body.items).toMatchObject([{ product_id: products[4], price_min: 14, price_max: 25 }]);

    const found = await call("GET", `/lookup?product_id=${products[4]}`);
    expect(found.body.matched_by).toBe("product");
    expect(found.body.items).toHaveLength(2);
    expect(found.body.items[0]).toMatchObject({ variant_id: second!.id, title: added.body.items[0].title, price: 25, available: 0, pack_quantity: 1 });
    expect((await call("GET", `/lookup?product_id=${MISSING}`)).body).toEqual({ matched_by: "product", items: [] });
    expect((await call("GET", "/lookup")).status).toBe(400);
    expect((await call("GET", `/lookup?q=x&product_id=${products[4]}`)).status).toBe(400);
  });

  it("a deleted product leaves the list", async () => {
    await emptyList();
    await setRole("admin");
    // No stock movement, so nothing keeps this product.
    const { data: product, error } = await db.from("products").insert({ slug: `favorite-${Date.now()}`, price: 3 }).select("id").single();
    expect(error).toBeNull();
    expect((await add(product!.id)).body.items).toMatchObject([{ product_id: product!.id, price_min: 3, price_max: 3 }]);
    const { error: gone } = await db.from("products").delete().eq("id", product!.id);
    expect(gone).toBeNull();
    expect(ids(await call("GET", "/favorites"))).toEqual([]);
  });
});
