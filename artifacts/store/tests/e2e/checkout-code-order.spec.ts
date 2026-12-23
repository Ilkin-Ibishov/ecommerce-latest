import { randomInt } from "node:crypto";
import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * E2E: a customer who is not signed in orders with the code sent to the number in the form (#588).
 * The code comes from GET /api/dev/last-otp, which exists only outside production; WhatsApp itself is not part of it.
 */
const checkoutForm = (page: Page) => page.locator("form").filter({ has: page.locator('input[type="tel"]') });
const codeStep = (page: Page) => page.getByRole("dialog").filter({ has: page.getByTestId("login-otp") });

/** The only seeded product with a variant and stock (scripts/seed-test-data.ts); an order for any other is refused. */
const IN_STOCK_SLUG = "test-product-1";

/** A number no other test uses, on a mobile prefix the API sends codes to. */
const newPhone = () => `+99470${randomInt(1_000_000, 9_999_999)}`;

function getServiceClient(): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed");
  return createClient(url, key, { global: { headers: { "x-store-id": "00000000-0000-4000-8000-000000000001" } }, auth: { persistSession: false } });
}

async function sentCode(request: APIRequestContext, phone: string): Promise<string> {
  const res = await request.get("/api/dev/last-otp", { params: { phone } });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { code: string }).code;
}

async function openCodeStep(page: Page, phone: string, name: string) {
  await page.goto(`/az/products/${IN_STOCK_SLUG}`);
  const add = page.locator("main button").filter({ hasText: /səbətə/i }).first();
  await expect(add).toBeVisible({ timeout: 15_000 });
  await add.click();
  await page.goto("/az/checkout");
  await expect(checkoutForm(page).locator("ul li").first()).toBeVisible({ timeout: 10_000 });
  await checkoutForm(page).locator("input").nth(0).fill(name);
  await page.locator('input[type="tel"]').fill(phone);
  await checkoutForm(page).locator("input").nth(2).fill("Baku, Narimanov, Test Street 12");
  await checkoutForm(page).locator('button[type="submit"]').click();
  await expect(codeStep(page)).toContainText(phone, { timeout: 10_000 });
}

async function typeCode(page: Page, code: string) {
  await page.getByTestId("login-otp").fill(code);
  await codeStep(page).getByRole("button", { name: "Təsdiqlə və sifariş ver" }).click();
}

/** Types the right code; a refused order fails with the server's answer, not only with a missing heading. */
async function orderWithCode(page: Page, code: string) {
  const answer = page.waitForResponse((r) => r.url().endsWith("/api/orders") && r.request().method() === "POST", { timeout: 20_000 });
  await typeCode(page, code);
  const res = await answer;
  expect(res.status(), await res.text()).toBe(201);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sifariş qəbul edildi!", { timeout: 10_000 });
}

async function ordersOf(db: SupabaseClient, phone: string) {
  const { data, error } = await db.from("orders").select("id, user_id, customer_name").eq("customer_phone", phone);
  if (error) throw new Error(`orders: ${error.message}`);
  return data;
}

async function userOf(db: SupabaseClient, phone: string) {
  const { data, error } = await db.from("users").select("id, full_name").eq("phone", phone).maybeSingle();
  if (error) throw new Error(`users: ${error.message}`);
  return data;
}

test.describe("Checkout with a code, signed out", () => {
  test("a number with no account: a wrong code orders nothing, the right one makes the account and one order", async ({ page, request }) => {
    const db = getServiceClient();
    const phone = newPhone();
    await openCodeStep(page, phone, "Yeni Müştəri");
    const code = await sentCode(request, phone);

    await typeCode(page, code === "100000" ? "100001" : "100000");
    await expect(codeStep(page).getByRole("alert")).toBeVisible({ timeout: 10_000 });
    expect(await userOf(db, phone)).toBeNull();
    expect(await ordersOf(db, phone)).toHaveLength(0);

    await orderWithCode(page, code);
    const user = await userOf(db, phone);
    expect(user).toMatchObject({ full_name: "Yeni Müştəri" });
    const orders = await ordersOf(db, phone);
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ user_id: user!.id, customer_name: "Yeni Müştəri" });
  });

  test("a number with an account: the page reloads while the customer reads the code, the order still goes through", async ({ page, request }) => {
    const db = getServiceClient();
    const phone = newPhone();
    // The account exists before the visit; `request` keeps its own cookies, so the page stays signed out.
    const mock = await request.post("/api/dev/mock-otp", { data: { phone } });
    const { code: first } = (await mock.json()) as { code: string };
    const verified = await request.post("/api/auth/otp/verify", { data: { phone, code: first } });
    expect(verified.ok()).toBe(true);
    const before = await userOf(db, phone);
    expect(before).not.toBeNull();

    await openCodeStep(page, phone, "Köhnə Müştəri");
    const code = await sentCode(request, phone);
    await page.reload();
    await expect(codeStep(page)).toContainText(phone, { timeout: 15_000 });
    expect(await sentCode(request, phone)).toBe(code);

    await orderWithCode(page, code);
    expect((await userOf(db, phone))?.id).toBe(before!.id);
    const orders = await ordersOf(db, phone);
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ user_id: before!.id });
  });
});
