import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";
import { DEFAULT_STORE_ID, serviceClient } from "./helpers/store.js";

/**
 * #169 adversarial matrix, part 2: an admin of store A holds the ids of store B's rows and tries to
 * read, change and delete them on every admin route. Every attempt must fail AND leave the row as it was
 * (checked in the database with the service role). Matrix: docs/tests/store-isolation-matrix.md.
 */
const BASE = `http://localhost:${process.env.PORT || "5000"}/api`;
// #367: the database refuses a service-role write with no store, so each store's rows go through a client that names
// it. No header only for stores, store_domains and Auth admin calls, which have no store guard.
const platformDb = serviceClient(null);
const dbA = serviceClient(DEFAULT_STORE_ID);
const STORE_A = DEFAULT_STORE_ID;
const run = randomUUID().slice(0, 8);
const HOST_B = `cross-b-${run}.matrix.test`;
const storeB = randomUUID();
const dbB = serviceClient(storeB);
const asA = { "X-Store-Host": "localhost" };
const asB = { "X-Store-Host": HOST_B };
let session: AuthSession;
const ids = { coupon: "", banner: "", product: "", category: "", order: "" };
let orderUser: { userId: string; phone: string } | undefined;

const call = (method: string, path: string, headers: Record<string, string>, body?: unknown, token?: string) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...headers,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const asAdminA = (method: string, path: string, body?: unknown) => call(method, path, asA, body, session.accessToken);

beforeAll(async () => {
  const s = await platformDb.from("stores").insert({ id: storeB, slug: `cross-${run}`, status: "active" });
  expect(s.error).toBeNull();
  await platformDb.from("store_domains").insert({ store_id: storeB, hostname: HOST_B, verified_at: new Date().toISOString() });
  const c = await dbB.from("coupons").insert({ store_id: storeB, code: `XB${run}`, discount_type: "percentage", discount_value: 10 }).select("id").single();
  const b = await dbB.from("banners").insert({ store_id: storeB, title: `banner-b-${run}` }).select("id").single();
  const p = await dbB.from("products").insert({ store_id: storeB, slug: `prod-b-${run}`, price: 5 }).select("id").single();
  const k = await dbB.from("categories").insert({ store_id: storeB, slug: `cat-b-${run}` }).select("id").single();
  for (const r of [c, b, p, k]) expect(r.error).toBeNull();
  ids.coupon = c.data!.id;
  ids.banner = b.data!.id;
  ids.product = p.data!.id;
  ids.category = k.data!.id;

  session = await loginTestUser(BASE.replace("/api", ""), generatePhone());
  await dbA.from("users").update({ role: "admin" }).eq("id", session.userId);
  // A customer of store B with an order of its own.
  const phone = generatePhone();
  const cu = await platformDb.auth.admin.createUser({ phone: phone.replace("+", ""), phone_confirm: true, app_metadata: { store_id: storeB } });
  expect(cu.error).toBeNull();
  orderUser = { userId: cu.data.user!.id, phone };
  const row = await dbB.from("users").select("id, store_id").eq("id", orderUser.userId).maybeSingle();
  if (row.data?.store_id !== storeB) {
    // store_id is immutable, so replace the default-store row with one that belongs to B.
    await serviceClient(row.data?.store_id ?? DEFAULT_STORE_ID).from("users").delete().eq("id", orderUser.userId);
    const fix = await dbB.from("users").insert({ id: orderUser.userId, store_id: storeB, phone, role: "customer" });
    expect(fix.error, `users row store_id=${row.data?.store_id}, error=${JSON.stringify(row.error)}`).toBeNull();
  }
  const o = await dbB
    .from("orders")
    .insert({
      store_id: storeB,
      user_id: orderUser.userId,
      customer_name: "B Customer",
      customer_phone: phone,
      delivery_address: "B street",
      subtotal_azn: 5,
      total_azn: 5,
    })
    .select("id")
    .single();
  expect(o.error).toBeNull();
  ids.order = o.data!.id;
});

afterAll(async () => {
  await dbB.from("orders").delete().eq("id", ids.order);
  await dbB.from("coupons").delete().eq("id", ids.coupon);
  await dbB.from("banners").delete().eq("id", ids.banner);
  await dbB.from("products").delete().eq("id", ids.product);
  await dbB.from("categories").delete().eq("id", ids.category);
  if (orderUser) await platformDb.auth.admin.deleteUser(orderUser.userId);
  if (session) await cleanupTestUser(session.userId);
  await platformDb.from("store_domains").delete().eq("store_id", storeB);
  await platformDb.from("stores").delete().eq("id", storeB);
});

describe("admin of A with ids of B on host A", () => {
  it("cannot change or delete B's coupon, banner, product or category", async () => {
    const attempts: [string, string, unknown?][] = [
      ["PATCH", `/admin/coupons/${ids.coupon}`, { is_active: false }],
      ["DELETE", `/admin/coupons/${ids.coupon}`],
      ["PATCH", `/admin/banners/${ids.banner}`, { title: "hacked" }],
      ["DELETE", `/admin/banners/${ids.banner}`],
      ["PATCH", `/admin/products/${ids.product}/price`, { price: 1 }],
      ["PATCH", `/admin/products/${ids.product}/stock`, { stock: 99 }],
      ["DELETE", `/admin/products/${ids.product}`],
      ["PATCH", `/admin/categories/${ids.category}`, { slug: `hacked-${run}` }],
      ["DELETE", `/admin/categories/${ids.category}`],
    ];
    for (const [m, path, body] of attempts) {
      const res = await asAdminA(m, path, body);
      expect(res.status, `${m} ${path}`).toBeGreaterThanOrEqual(400);
    }
    const coupon = await dbB.from("coupons").select("is_active").eq("id", ids.coupon).single();
    const banner = await dbB.from("banners").select("title").eq("id", ids.banner).single();
    const product = await dbB.from("products").select("price, stock").eq("id", ids.product).single();
    const category = await dbB.from("categories").select("slug").eq("id", ids.category).single();
    expect(coupon.data?.is_active).toBe(true);
    expect(banner.data?.title).toBe(`banner-b-${run}`);
    expect(Number(product.data?.price)).toBe(5);
    expect(product.data?.stock).toBe(0);
    expect(category.data?.slug).toBe(`cat-b-${run}`);
  });

  it("cannot change B's order status or notes, and reads none of its notifications", async () => {
    const st = await asAdminA("PATCH", `/admin/orders/${ids.order}/status`, { status: "cancelled", cancel_reason: "Isolation test" });
    expect(st.status).toBeGreaterThanOrEqual(400);
    const nt = await asAdminA("PATCH", `/admin/orders/${ids.order}/notes`, { notes: "hacked" });
    expect(nt.status).toBeGreaterThanOrEqual(400);
    const order = await dbB.from("orders").select("status").eq("id", ids.order).single();
    expect(order.data?.status).not.toBe("cancelled");
    const notes = await dbB.from("order_admin_notes").select("id").eq("order_id", ids.order);
    expect(notes.data ?? []).toHaveLength(0);
  });

  it("admin lists never contain B's rows", async () => {
    const coupons = (await (await asAdminA("GET", "/admin/coupons")).json()) as { code?: string }[] | { items?: { code: string }[] };
    expect(JSON.stringify(coupons)).not.toContain(`XB${run}`);
    const products = await (await asAdminA("GET", "/admin/products")).text();
    expect(products).not.toContain(`prod-b-${run}`);
    const banners = await (await asAdminA("GET", "/admin/banners")).text();
    expect(banners).not.toContain(`banner-b-${run}`);
    const orders = await (await asAdminA("GET", "/admin/orders/export")).text();
    expect(orders).not.toContain("B Customer");
    const users = await (await asAdminA("GET", "/admin/users")).text();
    expect(users).not.toContain(orderUser!.phone);
  });
});

describe("anonymous and session reuse across stores", () => {
  it("an x-store-id header cannot select another store: host decides", async () => {
    const res = await call("GET", "/categories", { ...asA, "x-store-id": storeB });
    const body = await res.text();
    expect(body).not.toContain(`cat-b-${run}`);
    const res2 = await call("GET", "/categories", { ...asB, "x-store-id": STORE_A });
    const body2 = await res2.text();
    expect(body2).toContain(`cat-b-${run}`);
  });

  it("an OTP issued for store A does not log in on store B", async () => {
    const phone = generatePhone();
    const mock = await fetch(`${BASE}/dev/mock-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone }),
    });
    const { code } = (await mock.json()) as { code: string };
    // Outside production the sign-in store comes from X-Store-Id (the code above was issued for store A).
    const res = await call("POST", "/auth/otp/verify", { ...asB, "X-Store-Id": storeB }, { phone, code });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it("an access token of store A's customer is not a session on store B", async () => {
    const res = await call("GET", "/profile", asB, undefined, session.accessToken);
    expect([401, 403, 404]).toContain(res.status);
    const orders = await call("GET", "/profile/orders", asB, undefined, session.accessToken);
    expect(orders.status).toBeGreaterThanOrEqual(400);
  });

  it("A's token reads none of B's orders", async () => {
    for (const [host, token] of [[asA, session.accessToken], [asB, session.accessToken]] as const) {
      const list = await call("GET", "/profile/orders", host, undefined, token);
      expect(await list.text()).not.toContain(ids.order);
      const one = await call("GET", `/orders/${ids.order}`, host, undefined, token);
      expect(one.status).toBeGreaterThanOrEqual(400);
    }
  });
});

describe("platform routes with a store token", () => {
  it("a store admin token is refused by platform routes", async () => {
    for (const path of ["/platform/stores", `/platform/stores/${storeB}/invoices`, "/platform/plans"]) {
      const res = await call("GET", path, asA, undefined, session.accessToken);
      // 500 is acceptable here only because CI has no control plane; the point is no data and no 2xx.
      expect(res.status, path).toBeGreaterThanOrEqual(400);
    }
  });
});
