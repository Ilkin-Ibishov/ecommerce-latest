// S16 launch smoke (spec docs/tasks/s16-launch-gate.md, criterion 9). Plain Node 22, built-in fetch, no packages.
//
// Local:      API_URL=http://127.0.0.1:5000 PLATFORM_DOMAIN=localtest.me SMOKE_OTP=log SMOKE_API_LOG=/tmp/api-server.log \
//             node scripts/launch/smoke.mjs
// Production: API_URL=https://api.<domain> PLATFORM_DOMAIN=<domain> SMOKE_OTP=prompt \
//             SMOKE_PHONE_OWNER_A=+994... SMOKE_PHONE_OWNER_B=+994... SMOKE_PHONE_SHOPPER=+994... node scripts/launch/smoke.mjs
//
// Env: API_URL, PLATFORM_DOMAIN (stores live at <slug>.<PLATFORM_DOMAIN>; must match the API's PLATFORM_DOMAIN),
// SMOKE_OTP (log | prompt, see smoke-lib.mjs), SMOKE_API_LOG (log mode), SMOKE_PHONE_OWNER_A/_OWNER_B/_SHOPPER
// (default: random numbers, local only; a phone can sign up only one store, so production needs fresh ones),
// optional SUPABASE_URL + SUPABASE_ANON_KEY (the public anon key): also reads the order list the way the admin
// page does (PostgREST with the owner's session, RLS). Codes come from the API's own sign-up and sign-in routes.
//
// Activation: the sign-up route activates the store itself only when the API runs with MULTI_TENANT_ACTIVATION=1
// and reaches the control plane (CONTROL_PLANE_SUPABASE_URL/_SERVICE_KEY, PUBLIC_API_URL). No secret is needed here.
// The run creates two stores, two owners, a shopper, a product, a coupon and an order each time; it deletes nothing.
// Prints "PASS <step>" or "FAIL <step>: <reason>" and exits 1 at the first failure. Never prints codes or tokens.
import { randomBytes } from "node:crypto";
import { apiUrl, call, expectStatus, checkOtpConfig, otpMark, otpCode, randomPhone, newKey, StepError } from "./smoke-lib.mjs";

const domain = (process.env.PLATFORM_DOMAIN ?? "").trim().toLowerCase();
const run = randomBytes(3).toString("hex");
const QTY = 2;
const PRICE = 20;
const ctx = {};

async function signUpStore(label, phone) {
  const slug = `smoke-${label}-${run}`;
  const mark = otpMark();
  expectStatus(await call("POST", "/public/signup/otp", { body: { phone } }), 200, `sign-up code for store ${label}`);
  const code = await otpCode(phone, mark, `sign-up of ${slug}`);
  const body = expectStatus(await call("POST", "/public/signup", {
    body: { phone, code, slug, name: `Smoke ${label.toUpperCase()} ${run}`, accepted_terms: true },
  }), 201, `sign-up of store ${label}`);
  if (body.hostname !== `${slug}.${domain}`) throw new StepError(`sign-up answered host ${body.hostname}, expected ${slug}.${domain}`);
  if (body.status !== "active") {
    throw new StepError(`store ${label} is "${body.status}", not active: the API activates on sign-up only with MULTI_TENANT_ACTIVATION=1 and a reachable control plane`);
  }
  const byHost = expectStatus(await call("GET", `/public/store-by-host?host=${encodeURIComponent(body.hostname)}`), 200, "store-by-host");
  if (byHost.status !== "active" || byHost.slug !== slug) throw new StepError(`store-by-host says ${byHost.slug}/${byHost.status}`);
  return { slug, host: body.hostname, id: byHost.id, phone };
}

async function signIn(host, phone, purpose) {
  const mark = otpMark();
  expectStatus(await call("POST", "/auth/otp/request", { host, body: { phone } }), 200, `${purpose}: code request`);
  const code = await otpCode(phone, mark, purpose);
  const body = expectStatus(await call("POST", "/auth/otp/verify", { host, body: { phone, code } }), 200, `${purpose}: verify`);
  if (typeof body.access_token !== "string") throw new StepError(`${purpose}: no session in the answer`);
  return body.access_token;
}

async function availability(store, token, productId) {
  const body = expectStatus(await call("GET", "/admin/inventory/availability", { host: store.host, token }), 200, "availability");
  const row = (body.rows ?? []).find((r) => r.product_id === productId);
  if (!row) throw new StepError("the product has no availability row");
  return { onHand: Number(row.on_hand), reserved: Number(row.reserved_quantity), available: Number(row.available_quantity) };
}

/** The order list as the admin page reads it (PostgREST, owner's session, RLS). Skipped without the anon key. */
async function uiOrderIds(token, orderId) {
  const url = (process.env.SUPABASE_URL ?? "").replace(/\/+$/, "");
  const anon = process.env.SUPABASE_ANON_KEY ?? "";
  if (!url || !anon) {
    if (!uiOrderIds.warned) console.log("NOTE  SUPABASE_URL/SUPABASE_ANON_KEY not set: the admin page's order read is skipped");
    uiOrderIds.warned = true;
    return null;
  }
  const res = await fetch(`${url}/rest/v1/orders?select=id&id=eq.${orderId}`, { headers: { apikey: anon, Authorization: `Bearer ${token}` } });
  if (res.status !== 200) throw new StepError(`order list via Supabase: HTTP ${res.status}`);
  return (await res.json()).map((o) => o.id);
}

async function exportHas(store, token, orderId) {
  const res = await call("GET", `/admin/orders/export?q=${orderId}`, { host: store.host, token });
  expectStatus(res, 200, "admin order export");
  return res.text.includes(`"${orderId.slice(0, 8).toUpperCase()}"`);
}

const steps = [
  ["signup-store-a", async () => {
    ctx.a = await signUpStore("a", process.env.SMOKE_PHONE_OWNER_A || randomPhone());
  }],
  ["owner-sign-in", async () => {
    ctx.ownerA = await signIn(ctx.a.host, ctx.a.phone, `owner of ${ctx.a.slug}`);
    expectStatus(await call("GET", "/admin/coupons", { host: ctx.a.host, token: ctx.ownerA }), 200, "owner opens an admin list");
  }],
  ["product-stock-coupon", async () => {
    const { host } = ctx.a;
    const token = ctx.ownerA;
    const product = expectStatus(await call("POST", "/admin/products", { host, token, body: {
      slug: `smoke-item-${run}`, price: PRICE, cost_price: 8, initial_quantity: 10, track_stock: true,
      translations: [{ lang_code: "az", title: `Smoke məhsul ${run}` }],
    } }), 201, "create product");
    ctx.productId = product.id;
    const variants = expectStatus(await call("GET", `/admin/products/${product.id}/variants`, { host, token }), 200, "list variants").variants ?? [];
    const variant = variants.find((v) => v.is_default) ?? variants[0];
    if (!variant) throw new StepError("the new product has no variant");
    ctx.variantId = variant.id;
    ctx.before = await availability(ctx.a, token, product.id);
    if (ctx.before.available !== 10) throw new StepError(`expected 10 available, got ${ctx.before.available}`);
    ctx.coupon = `SMOKE${run.toUpperCase()}`;
    expectStatus(await call("POST", "/admin/coupons", { host, token, body: { code: ctx.coupon, discount_type: "percentage", discount_value: 10 } }), [200, 201], "create coupon");
  }],
  ["shopper-cod-order", async () => {
    const phone = process.env.SMOKE_PHONE_SHOPPER || randomPhone();
    const token = await signIn(ctx.a.host, phone, `shopper on ${ctx.a.slug}`);
    // Online orders have no payment field: the customer pays cash on delivery (the courier collects it).
    const order = { items: [{ product_id: ctx.productId, variant_id: ctx.variantId, quantity: QTY }],
      customer_name: "Smoke Shopper", customer_phone: phone, delivery_address: "Smoke test, Baku",
      coupon_code: ctx.coupon, displayed_total: PRICE * QTY * 0.9 };
    const key = newKey();
    let res = await call("POST", "/orders", { host: ctx.a.host, token, body: order, headers: { "Idempotency-Key": key } });
    if (res.status === 409 && res.body?.error === "total_changed") {
      // The store charges a delivery fee: show the totals the server quoted, as the checkout page does.
      order.displayed_total = Math.round((res.body.subtotal - res.body.discount) * 100) / 100;
      order.displayed_delivery_fee = res.body.delivery_fee;
      res = await call("POST", "/orders", { host: ctx.a.host, token, body: order, headers: { "Idempotency-Key": key } });
    }
    ctx.orderId = expectStatus(res, 201, "place order").orderId;
    const placed = expectStatus(await call("GET", `/orders/${ctx.orderId}`, { host: ctx.a.host, token }), 200, "shopper reads the order");
    if (!(Number(placed.discount_azn) > 0) || !placed.coupon_id) throw new StepError("the coupon was not applied to the order");
  }],
  ["owner-sees-order", async () => {
    if (!(await exportHas(ctx.a, ctx.ownerA, ctx.orderId))) throw new StepError("the order is not in the owner's order export");
    expectStatus(await call("GET", `/orders/${ctx.orderId}`, { host: ctx.a.host, token: ctx.ownerA }), 200, "owner opens the order");
    const ids = await uiOrderIds(ctx.ownerA, ctx.orderId);
    if (ids && !ids.includes(ctx.orderId)) throw new StepError("the order is missing from the admin order list (Supabase, RLS)");
  }],
  ["stock-held", async () => {
    const after = await availability(ctx.a, ctx.ownerA, ctx.productId);
    if (ctx.before.available - after.available !== QTY) {
      throw new StepError(`available went ${ctx.before.available} -> ${after.available}, expected a drop of ${QTY}`);
    }
  }],
  ["second-store-isolated", async () => {
    ctx.b = await signUpStore("b", process.env.SMOKE_PHONE_OWNER_B || randomPhone());
    const token = await signIn(ctx.b.host, ctx.b.phone, `owner of ${ctx.b.slug}`);
    if (await exportHas(ctx.b, token, ctx.orderId)) throw new StepError("store B's order export lists store A's order");
    expectStatus(await call("GET", `/orders/${ctx.orderId}`, { host: ctx.b.host, token }), [403, 404], "store B owner fetches store A's order");
    // This route answers 200 with a list; the list must hold nothing of store A's.
    const msgs = await call("GET", `/admin/orders/${ctx.orderId}/notifications`, { host: ctx.b.host, token });
    expectStatus(msgs, [200, 403, 404], "store B owner reads the order's messages");
    if (msgs.status === 200 && (!Array.isArray(msgs.body) || msgs.body.length > 0)) throw new StepError("store B sees messages of store A's order");
    const ids = await uiOrderIds(token, ctx.orderId);
    if (ids && ids.length > 0) throw new StepError("store B's admin order list (Supabase, RLS) shows store A's order");
    expectStatus(await call("GET", "/admin/coupons", { host: ctx.b.host, token: ctx.ownerA }), 403, "store A owner on store B admin");
  }],
  ["unknown-host", async () => {
    const host = `nobody-${run}.${domain}`;
    const lookup = await call("GET", `/public/store-by-host?host=${encodeURIComponent(host)}`);
    if (lookup.status !== 404 || lookup.body?.error !== "Store not found") throw new StepError(`store-by-host answered ${lookup.status}`);
    const scoped = await call("GET", "/categories", { host });
    if (scoped.status !== 404 || scoped.body?.error !== "Store not found") throw new StepError(`a store route answered ${scoped.status}`);
  }],
];

async function main() {
  let current = "config";
  try {
    if (!/^https?:\/\//.test(apiUrl)) throw new StepError("set API_URL, e.g. http://127.0.0.1:5000");
    if (!domain) throw new StepError("set PLATFORM_DOMAIN to the API's platform domain");
    checkOtpConfig();
    expectStatus(await call("GET", "/healthz"), 200, "health");
    for (const [name, fn] of steps) {
      current = name;
      await fn();
      console.log(`PASS ${name}`);
    }
  } catch (e) {
    console.log(`FAIL ${current}: ${e instanceof StepError ? e.message : `unexpected error (${e?.message ?? e})`}`);
    process.exit(1);
  }
}

await main();
