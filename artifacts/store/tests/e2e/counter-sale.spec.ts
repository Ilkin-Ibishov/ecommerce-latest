import { test, expect, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createStockedVariant } from "../../../api-server/tests/helpers/stocked-variant";
import { ADMIN_STATE, loginAsAdmin } from "../helpers/admin-auth";

/**
 * Counter screen E2E test at phone and desktop width with a keyboard-wedge scanner.
 * Runs in CI `integration-e2e` (Playwright E2E step).
 */
function getServiceClient(): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  if (!url) throw new Error("SUPABASE_URL environment variable is missing");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY environment variable is missing");
  return createClient(url, key, { global: { headers: { "x-store-id": "00000000-0000-4000-8000-000000000001" } }, auth: { persistSession: false } });
}

// The admin session saved by auth.setup.ts: no OTP sign-in per test.
test.use({ storageState: ADMIN_STATE });

async function createVariantWithBarcode(db: SupabaseClient, actor: string) {
  const variantId = await createStockedVariant(db, actor, 5, 4);
  const barcode = "299" + Date.now() + Math.floor(Math.random() * 1000);
  const { error } = await db.from("variant_barcodes").insert({
    variant_id: variantId,
    barcode,
    source: "internal",
  });
  if (error) throw new Error(`variant_barcodes insert: ${error.message}`);
  return { variantId, barcode };
}

async function runCounterSaleFlow(page: Page, db: SupabaseClient, variantId: string, barcode: string, isPhone = false) {
  // The admin UI runs in English in this spec (loginAsAdmin waits for "Dashboard"), so every
  // accessible name below is the en dictionary value. Before round 1 the till had hardcoded
  // Azerbaijani literals; it is translated now, so az strings here would never match.
  await page.goto("/admin/counter");
  await expect(page.getByRole("heading", { name: "Counter" })).toBeVisible({ timeout: 20000 });

  // Scan without clicking the input: prove initial focus. The "Counter" h1 is the module header (NAV-1), which
  // renders before the lazy page chunk, so wait for the lookup box itself to hold focus before typing.
  await expect(page.getByRole("textbox", { name: "Barcode or product name" })).toBeFocused({ timeout: 20000 });
  await page.keyboard.type(barcode);
  await page.keyboard.press("Enter");

  // Wait for the cart line to appear
  const cartLines = page.locator("ul.divide-y li");
  await expect(cartLines.first()).toBeVisible({ timeout: 10000 });

  // Scan again: prove focus returned after lookup
  await page.keyboard.type(barcode);
  await page.keyboard.press("Enter");

  // Expect one cart line with quantity 2 and total 8.00 AZN
  await expect(cartLines).toHaveCount(1);
  await expect(cartLines.first().getByRole("spinbutton")).toHaveValue("2");
  await expect(page.getByLabel("Payment", { exact: true }).getByText("8.00 AZN")).toBeVisible();

  // Payment method selection
  await page.getByRole("radio", { name: "Cash" }).click();

  if (isPhone) {
    const noSidewaysScroll = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(noSidewaysScroll).toBe(true);
  }

  await page.getByRole("button", { name: "Complete" }).click();
  await page.locator("#tendered-amount-modal").fill("10");
  await page.getByRole("button", { name: "Confirm & Complete Sale" }).click();

  await expect(page.locator("#inpage-receipt")).toBeVisible({ timeout: 10000 });
  await expect(page.locator("#inpage-receipt")).toContainText("8.00");
  await page.getByRole("button", { name: "New Sale" }).click();

  // Status message
  await expect(page.getByRole("status")).toHaveText(/Sale #\d+ completed\./, { timeout: 10000 });

  // Verify DB with service client
  const { data: lineRows } = await db.from("counter_sale_lines").select("sale_id").eq("variant_id", variantId);
  const saleIds = (lineRows ?? []).map((l) => l.sale_id);
  const { data: saleRow, error: saleErr } = await db
    .from("counter_sales")
    .select("status, total_amount")
    .in("id", saleIds)
    .order("created_at", { ascending: false })
    .limit(1)
    .single();
  expect(saleErr).toBeNull();
  expect(saleRow).toMatchObject({ status: "posted", total_amount: 8 });

  const { data: varRow } = await db.from("product_variants").select("on_hand").eq("id", variantId).single();
  expect(Number(varRow?.on_hand)).toBe(3);
}

// #578: one tap adds a favourite, and the next scan needs no click. The favourites list holds five products per store and
// the two widths run at the same time, so each test takes its own product out again.
async function runFavoriteThenScan(page: Page, db: SupabaseClient, variantId: string, barcode: string) {
  const { data: variant, error } = await db
    .from("product_variants").select("product_id, products ( product_translations ( title ) )").eq("id", variantId).single();
  if (error) throw new Error(`product_variants: ${error.message}`);
  const { product_id, products } = variant as unknown as { product_id: string; products: { product_translations: { title: string }[] } };
  const { error: addErr } = await db.from("counter_favorites").insert({ product_id });
  if (addErr) throw new Error(`counter_favorites insert: ${addErr.message}`);
  try {
    await page.goto("/admin/counter");
    const favorite = page.getByRole("region", { name: "Favourites" }).getByRole("button", { name: products.product_translations[0].title });
    await expect(favorite).toHaveText(/4\.00 AZN$/, { timeout: 20000 });
    await favorite.click();
    const quantity = page.locator("ul.divide-y li").first().getByRole("spinbutton");
    await expect(quantity).toHaveValue("1", { timeout: 10000 });

    await page.keyboard.type(barcode);
    await page.keyboard.press("Enter");
    await expect(quantity).toHaveValue("2", { timeout: 10000 });
    await expect(page.locator("ul.divide-y li")).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await db.from("counter_favorites").delete().eq("product_id", product_id);
  }
}

test.describe("Counter Screen E2E", () => {
  let db: SupabaseClient;
  let actor: string;

  test.beforeAll(async () => {
    db = getServiceClient();
    const { data: user, error: userErr } = await db
      .from("users")
      .select("id")
      .eq("phone", "+994550000001")
      .single();
    if (userErr || !user) throw new Error(`admin user lookup: ${userErr?.message}`);
    actor = user.id;
  });

  test.describe("Desktop Viewport", () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test("completes counter sale with wedge scanner at desktop width", async ({ page }) => {
      await loginAsAdmin(page);
      const { variantId, barcode } = await createVariantWithBarcode(db, actor);
      await runCounterSaleFlow(page, db, variantId, barcode, false);
    });

    test("a tapped favourite, then a scan without a click, at desktop width", async ({ page }) => {
      await loginAsAdmin(page);
      const { variantId, barcode } = await createVariantWithBarcode(db, actor);
      await runFavoriteThenScan(page, db, variantId, barcode);
    });
  });

  test.describe("Phone Viewport", () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test("completes counter sale with wedge scanner at phone width without sideways scroll", async ({ page }) => {
      await loginAsAdmin(page);
      const { variantId, barcode } = await createVariantWithBarcode(db, actor);
      await runCounterSaleFlow(page, db, variantId, barcode, true);
    });

    test("a tapped favourite, then a scan without a click, at phone width", async ({ page }) => {
      await loginAsAdmin(page);
      const { variantId, barcode } = await createVariantWithBarcode(db, actor);
      await runFavoriteThenScan(page, db, variantId, barcode);
    });
  });
});
