#!/usr/bin/env node
/**
 * Launch smoke test (issue #168): signup of a fresh store to its first cash-on-delivery order, over HTTP,
 * plus a browser check that an unknown subdomain shows the "store not found" page.
 * No app code is touched. Run it locally or against the test site:
 *
 *   SMOKE_API_URL=http://localhost:5000 SMOKE_PLATFORM_DOMAIN=ilk-electronics.xyz \
 *   SMOKE_OWNER_PHONE=+994550000003 SMOKE_CUSTOMER_PHONE=+994550000002 \
 *   node tests/smoke/launch-smoke.mjs
 *
 * Env (see README.md): SMOKE_API_URL, SMOKE_PLATFORM_DOMAIN (required), SMOKE_OWNER_PHONE (required),
 * SMOKE_CUSTOMER_PHONE (required), SMOKE_OTP_CODE (default 999999, the non-production bypass),
 * SMOKE_OTP_PROMPT=1 (type real WhatsApp codes), SMOKE_SLUG, SMOKE_BROWSER=1 (+ optional SMOKE_SITE_SCHEME,
 * default https), SMOKE_ALLOW_PROVISIONING=1 (local only: carry on when activation stops early), SMOKE_EXTRA_HOST (a host that must still work, e.g. shop.ilk-electronics.xyz).
 * The owner phone can sign up only once, so a rerun needs a new SMOKE_OWNER_PHONE (or delete the store first).
 */
import { createKit } from "./smoke-lib.mjs";

const env = (k, d) => (process.env[k] ?? "").trim() || d;
const API = env("SMOKE_API_URL", "http://localhost:5000").replace(/\/$/, "");
const DOMAIN = env("SMOKE_PLATFORM_DOMAIN", "");
const OWNER_PHONE = env("SMOKE_OWNER_PHONE", "");
const CUSTOMER_PHONE = env("SMOKE_CUSTOMER_PHONE", "");
const OTP_CODE = env("SMOKE_OTP_CODE", "999999");
const PROMPT = env("SMOKE_OTP_PROMPT", "") === "1";
const SLUG = env("SMOKE_SLUG", `smoke${Date.now().toString(36)}`);
const SCHEME = env("SMOKE_SITE_SCHEME", "https");
const BROWSER = env("SMOKE_BROWSER", "") === "1";
const EXTRA_HOST = env("SMOKE_EXTRA_HOST", "");
const ALLOW_PROVISIONING = env("SMOKE_ALLOW_PROVISIONING", "") === "1";

const { results, step, must, call, login, otpCode, browserCheck, setStoreId } = createKit({ API, OTP_CODE, PROMPT });

for (const [name, v] of [["SMOKE_PLATFORM_DOMAIN", DOMAIN], ["SMOKE_OWNER_PHONE", OWNER_PHONE], ["SMOKE_CUSTOMER_PHONE", CUSTOMER_PHONE]]) {
  if (!v) { console.error(`Missing ${name}. See the header of this file.`); process.exit(2); }
}

const HOST = `${SLUG}.${DOMAIN}`;
const UNKNOWN_HOST = `nostore${Date.now().toString(36)}.${DOMAIN}`;
console.log(`Smoke test against ${API}, new store ${HOST}\n`);

let storeId, ownerToken, productId, orderId;

await step("API is healthy", async () => {
  const r = await call("GET", "/healthz");
  must(r.status === 200, `healthz ${r.status}`);
});

await step("slug is available", async () => {
  const r = await call("GET", `/public/signup/slug-check?slug=${SLUG}`);
  must(r.status === 200 && r.body?.available === true, `slug-check ${r.status} ${JSON.stringify(r.body)}`);
});

const signedUp = await step("signup creates an active store", async () => {
  const otp = await call("POST", "/public/signup/otp", { json: { phone: OWNER_PHONE } });
  must(otp.status === 200, `signup otp ${otp.status} ${JSON.stringify(otp.body)}`);
  const code = await otpCode("signup");
  const r = await call("POST", "/public/signup", {
    json: { phone: OWNER_PHONE, code, slug: SLUG, name: "Smoke Owner", accepted_terms: true },
  });
  must(r.status === 201, `signup ${r.status} ${JSON.stringify(r.body)}`);
  must(r.body.hostname === HOST, `hostname ${r.body.hostname}`);
  if (r.body.status !== "active") {
    must(ALLOW_PROVISIONING, `store is "${r.body.status}" (is MULTI_TENANT_ACTIVATION=1 set on the API, and are the control-plane settings present?)`);
    console.log("      WARNING: store is still provisioning; continuing because SMOKE_ALLOW_PROVISIONING=1");
  }
});

if (signedUp) {
  await step("store resolves by host", async () => {
    const r = await call("GET", `/public/store-by-host?host=${HOST}`);
    must(r.status === 200 && (r.body?.status === "active" || ALLOW_PROVISIONING), `store-by-host ${r.status} ${JSON.stringify(r.body)}`);
    storeId = r.body.id;
    setStoreId(storeId);
    return storeId;
  });

  await step("owner signs in with OTP on the subdomain", async () => {
    ownerToken = await login(HOST, storeId, OWNER_PHONE, "owner");
  });
}

if (ownerToken) {
  await step("owner creates a product", async () => {
    const r = await call("POST", "/admin/products", {
      host: HOST, token: ownerToken,
      json: {
        slug: `smoke-product-${Date.now().toString(36)}`, price: 12.5, stock: 5, track_stock: true,
        translations: [{ lang_code: "az", title: "Smoke məhsul", description: "Smoke test" }],
      },
    });
    must(r.status === 201 && r.body?.id, `create product ${r.status} ${JSON.stringify(r.body)}`);
    productId = r.body.id;
  });

  if (productId) {
    await step("owner uploads a product photo", async () => {
      // 1x1 transparent PNG
      const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64");
      const form = new FormData();
      form.append("file", new Blob([png], { type: "image/png" }), "smoke.png");
      const r = await call("POST", `/admin/products/${productId}/images/upload`, { host: HOST, token: ownerToken, form });
      must(r.status === 201 || r.status === 200, `upload ${r.status} ${JSON.stringify(r.body)}`);
    });

    const customerToken = await (async () => {
      let tok;
      await step("customer signs in with OTP on the subdomain", async () => {
        tok = await login(HOST, storeId, CUSTOMER_PHONE, "customer");
      });
      return tok;
    })();

    if (customerToken) {
      await step("customer places a cash-on-delivery order", async () => {
        const r = await call("POST", "/orders", {
          host: HOST, token: customerToken,
          json: {
            items: [{ product_id: productId, quantity: 2 }], customer_name: "Smoke Customer",
            customer_phone: CUSTOMER_PHONE, delivery_address: "Baku, smoke test street 1",
            displayed_total: 25, displayed_delivery_fee: null,
          },
        });
        must(r.status === 201 && r.body?.orderId, `order ${r.status} ${JSON.stringify(r.body)}`);
        orderId = r.body.orderId;
        return `total ${r.body.total}`;
      });

      if (orderId) {
        await step("customer sees the order", async () => {
          const r = await call("GET", `/profile/orders/${orderId}`, { host: HOST, token: customerToken });
          must(r.status === 200, `profile order ${r.status}`);
        });
        await step("owner can act on the order (status change)", async () => {
          const r = await call("PATCH", `/admin/orders/${orderId}/status`, {
            host: HOST, token: ownerToken, json: { status: "phone_verified" },
          });
          must(r.status === 200, `status ${r.status} ${JSON.stringify(r.body)}`);
        });
        await step("order notification row exists (WhatsApp notice queued)", async () => {
          const r = await call("GET", `/admin/orders/${orderId}/notifications`, { host: HOST, token: ownerToken });
          must(r.status === 200 && Array.isArray(r.body), `notifications ${r.status}`);
          must(r.body.length > 0, "no notification recorded for the order");
          return `${r.body.length} row(s), status ${r.body[0].status ?? "?"}`;
        });
        await step("stock decreased from 5 to 3", async () => {
          const r = await call("GET", `/admin/products?pageSize=100`, { host: HOST, token: ownerToken });
          must(r.status === 200, `products ${r.status}`);
          const list = r.body?.products ?? [];
          const p = list.find((x) => x.id === productId);
          must(p, "product not in admin list");
          const qty = p.product_variants?.[0]?.on_hand ?? p.stock;
          must(Number(qty) === 3, `stock is ${qty}`);
        });
      }
    }
  }
}

await step("unknown subdomain: API answers store not found", async () => {
  const r = await call("GET", `/public/store-by-host?host=${UNKNOWN_HOST}`);
  must(r.status === 404, `expected 404, got ${r.status}`);
});

if (EXTRA_HOST) {
  await step(`existing host ${EXTRA_HOST} still resolves`, async () => {
    const r = await call("GET", `/public/store-by-host?host=${EXTRA_HOST}`);
    must(r.status === 200 && r.body?.status === "active", `store-by-host ${r.status}`);
  });
}

if (BROWSER) {
  await step("browser: unknown subdomain shows the not-found page", async () => {
    await browserCheck(async (page) => {
      await page.goto(`${SCHEME}://${UNKNOWN_HOST}/`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.getByText("Mağaza tapılmadı").waitFor({ timeout: 20000 });
    });
  });
  if (signedUp) {
    await step("browser: new store storefront loads", () => browserCheck(async (page) => {
      const res = await page.goto(`${SCHEME}://${HOST}/`, { waitUntil: "domcontentloaded", timeout: 30000 });
      must(res && res.status() < 400, `status ${res?.status()}`);
      await page.waitForTimeout(3000);
      must(!(await page.getByText("Mağaza tapılmadı").isVisible().catch(() => false)), "store-not-found page shown");
      must(!(await page.getByText("Tezliklə açılır").isVisible().catch(() => false)), "coming-soon page shown");
    }));
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} steps passed`);
if (signedUp) console.log(`Test store left behind: ${HOST} (delete it from the platform admin when done)`);
process.exit(failed.length ? 1 : 0);
