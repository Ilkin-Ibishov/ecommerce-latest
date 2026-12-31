import { test, expect, type Locator, type Page } from "@playwright/test";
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

// #872 (TILL-1 AC 12, 13 and the focus claims): a category in the till's left menu holding this test's product. Each
// test makes its own, so the two widths running at the same time never share one, and takes it out again.
async function withCategory(db: SupabaseClient, variantId: string, run: (title: string) => Promise<void>) {
  const { data: variant, error } = await db.from("product_variants").select("product_id").eq("id", variantId).single();
  if (error || !variant) throw new Error(`product_variants: ${error?.message}`);
  const title = `e2e-menu-${crypto.randomUUID()}`;
  const { data: category, error: catErr } = await db.from("categories").insert({ slug: title }).select("id").single();
  if (catErr || !category) throw new Error(`categories insert: ${catErr?.message}`);
  try {
    const { error: linkErr } = await db.from("product_categories").insert({ product_id: variant.product_id, category_id: category.id });
    if (linkErr) throw new Error(`product_categories insert: ${linkErr.message}`);
    await run(title);
  } finally {
    // Left behind, the category would show on the shared e2e store's other tills.
    const unlinked = await db.from("product_categories").delete().eq("category_id", category.id);
    const removed = await db.from("categories").delete().eq("id", category.id);
    const failed = unlinked.error ?? removed.error;
    if (failed) throw new Error(`category cleanup: ${failed.message}`);
  }
}

/** #921: in view is not uncovered. The point in the middle of the element must land on the element itself (an overlay
 * with pointer-events: none is not seen, and only the middle is tested). */
async function expectUncovered(target: Locator, what: string) {
  await expect.poll(() => target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit !== null && (hit === el || el.contains(hit));
  }), `${what} is not covered by the open list`).toBe(true);
}

/** Opens the category's list from the menu, with one line on the receipt, and checks the scan box keeps the focus. */
async function openCategoryList(page: Page, barcode: string, title: string) {
  await page.goto("/admin/counter");
  const scan = page.getByRole("textbox", { name: "Barcode or product name" });
  await expect(scan).toBeFocused({ timeout: 20000 });
  await page.keyboard.type(barcode);
  await page.keyboard.press("Enter");
  await expect(page.locator("ul.divide-y li").first()).toBeVisible({ timeout: 10000 });
  await page.getByRole("group", { name: "Product lists" }).getByRole("button", { name: title, exact: true }).click({ timeout: 20000 });
  await expect(page.getByRole("region", { name: title, exact: true })).toBeVisible();
  await expect(scan, "a menu press leaves the focus in the scan box").toBeFocused();
  return scan;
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

  test.describe("Desktop 1366x768 with a list open (#872)", () => {
    test.use({ viewport: { width: 1366, height: 768 } });

    test("the total and Complete stay in view and uncovered, and Esc gives the focus back to the scan box", async ({ page }) => {
      await loginAsAdmin(page);
      const { variantId, barcode } = await createVariantWithBarcode(db, actor);
      await withCategory(db, variantId, async (title) => {
        const scan = await openCategoryList(page, barcode, title);
        const total = page.getByLabel("Payment", { exact: true }).getByText("4.00 AZN");
        const complete = page.getByRole("button", { name: "Complete" });
        await expect(total).toBeInViewport();
        await expect(complete).toBeInViewport();
        await expectUncovered(total, "the total");
        await expectUncovered(complete, "Complete");
        await page.keyboard.press("Escape");
        await expect(page.getByRole("region", { name: title, exact: true })).toHaveCount(0);
        await expect(scan, "Esc closes the list and the scan box keeps the focus").toBeFocused();
      });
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

  test.describe("Phone 390 px with a list open (#872)", () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test("the page has no sideways scroll with the menu strip and a list open", async ({ page }) => {
      await loginAsAdmin(page);
      const { variantId, barcode } = await createVariantWithBarcode(db, actor);
      await withCategory(db, variantId, async (title) => {
        await openCategoryList(page, barcode, title);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      });
    });
  });
});
