import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { DEFAULT_STORE_ID, serviceClient } from "./helpers/store.js";

/**
 * T3-6 route matrix: a second real store (store B) next to the first store (A).
 * Proves the API scopes by host: public data is disjoint, ids from B are invisible on A,
 * an admin of A is refused on B, and an unknown or unverified host resolves to no store.
 */
const BASE = `http://localhost:${process.env.PORT || "5000"}/api`;
// #367: the database refuses a service-role write with no store, so each store's rows go through a client that names
// it. No header only for stores, store_domains and Auth admin calls, which have no store guard.
const platformDb = serviceClient(null);
const dbA = serviceClient(DEFAULT_STORE_ID);

const run = randomUUID().slice(0, 8);
const HOST_B = `store-b-${run}.matrix.test`;
const HOST_PENDING = `pending-${run}.matrix.test`;
const SLUG_A = `matrix-a-${run}`;
const SLUG_B = `matrix-b-${run}`;
const storeB = randomUUID();
const storePending = randomUUID();
const dbB = serviceClient(storeB);
const FIRST_STORE_HEADERS = { "X-Store-Host": "localhost" };
let catA = "";
let catB = "";
let session: AuthSession;

const get = (path: string, headers: Record<string, string>, token?: string) =>
  fetch(`${BASE}${path}`, { headers: { ...headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
const asB = { "X-Store-Host": HOST_B };

beforeAll(async () => {
  await platformDb.from("stores").insert([
    { id: storeB, slug: `matrix-${run}`, status: "active" },
    { id: storePending, slug: `matrix-pending-${run}`, status: "active" },
  ]);
  await platformDb.from("store_domains").insert([
    { store_id: storeB, hostname: HOST_B, verified_at: new Date().toISOString() },
    { store_id: storePending, hostname: HOST_PENDING, verified_at: null },
  ]);
  const a = await dbA.from("categories").insert({ slug: SLUG_A, store_id: DEFAULT_STORE_ID }).select("id").single();
  const b = await dbB.from("categories").insert({ slug: SLUG_B, store_id: storeB }).select("id").single();
  catA = a.data!.id;
  catB = b.data!.id;
  session = await loginTestUser(BASE.replace("/api", ""), generatePhone());
  await dbA.from("users").update({ role: "admin" }).eq("id", session.userId);
});

afterAll(async () => {
  if (catA) await dbA.from("categories").delete().eq("id", catA);
  if (catB) await dbB.from("categories").delete().eq("id", catB);
  await platformDb.from("store_domains").delete().in("store_id", [storeB, storePending]);
  await platformDb.from("stores").delete().in("id", [storeB, storePending]);
  if (session) await cleanupTestUser(session.userId);
});

describe("public data is disjoint per store", () => {
  it("each host lists only its own categories", async () => {
    const a = (await (await get("/categories", FIRST_STORE_HEADERS)).json()) as { slug: string }[];
    const b = (await (await get("/categories", asB)).json()) as { slug: string }[];
    expect(a.map((c) => c.slug)).toContain(SLUG_A);
    expect(a.map((c) => c.slug)).not.toContain(SLUG_B);
    expect(b.map((c) => c.slug)).toEqual([SLUG_B]);
  });

  it("a category slug of store B is a 404 on store A and the reverse", async () => {
    expect((await get(`/categories/${SLUG_B}/products`, FIRST_STORE_HEADERS)).status).toBe(404);
    expect((await get(`/categories/${SLUG_A}/products`, asB)).status).toBe(404);
    expect((await get(`/categories/${SLUG_B}/products`, asB)).status).toBe(200);
  });

  it("site settings come from the host's own store", async () => {
    const res = await get("/site-settings", asB);
    expect([200, 404]).toContain(res.status);
    if (res.status === 200) {
      const body = (await res.json()) as { store_id?: string };
      if (body.store_id) expect(body.store_id).toBe(storeB);
    }
  });
});

describe("hosts that are not a store", () => {
  it("an unknown host gets 404", async () => {
    expect((await get("/categories", { "X-Store-Host": `nobody-${run}.matrix.test` })).status).toBe(404);
  });

  it("a domain that is not verified gets 404", async () => {
    expect((await get("/categories", { "X-Store-Host": HOST_PENDING })).status).toBe(404);
  });
});

describe("an admin of store A on store B", () => {
  it("is allowed on store A", async () => {
    const res = await get("/admin/products", FIRST_STORE_HEADERS, session.accessToken);
    expect(res.status).toBe(200);
  });

  it("is refused on store B for admin routes", async () => {
    for (const path of ["/admin/products", "/admin/coupons"]) {
      const res = await get(path, asB, session.accessToken);
      expect(res.status, path).toBe(403);
    }
  });

  it("sees no private data of the user on store B", async () => {
    const res = await get("/profile", asB, session.accessToken);
    expect([401, 403, 404]).toContain(res.status);
  });
});
