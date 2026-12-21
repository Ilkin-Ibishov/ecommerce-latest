import { test, expect, type Page } from "@playwright/test";

// scripts/seed-test-data.ts (CI step "Seed test data") upserts test-product-1 with
// stock 20 on every run, so it is always in stock. The listing's first product is
// arbitrary (sort_order is 0 for nearly all rows) and may be out of stock.
const IN_STOCK_SLUG = "test-product-1";

async function openInStockProduct(page: Page): Promise<void> {
  await page.goto(`/az/products/${IN_STOCK_SLUG}`);
  await page.waitForURL("**/products/**");
}

// Az labels (Aria.cart, Aria.increaseQuantity in src/lib/i18n/messages/az/core.ts). Adding to the
// cart does not open the drawer: only the header cart button does (Header.tsx openCart).
const cartButton = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Səbət", exact: true });
const cartDrawer = (page: Page) =>
  page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Səbəti bağla" }) });
const addToCartButton = (page: Page) => page.locator("button").filter({ hasText: /səbətə|cart|корзин/i }).first();

/** The count badge sits inside the header cart button and is aria-hidden, so read its text. */
async function expectCartCount(page: Page, count: number): Promise<void> {
  await expect(cartButton(page)).toHaveText(String(count), { timeout: 10_000 });
}

/**
 * E2E: Cart Flow
 *
 * Tests the cart functionality:
 * - Add product to cart
 * - Cart drawer opens and shows item
 * - Quantity controls work
 * - Remove item from cart
 * - Cart persists across page navigation
 */

test.describe("Cart Flow", () => {
  test.beforeEach(async ({ page }) => {
    // Start fresh — clear localStorage to avoid stale cart data
    await page.goto("/az");
    await page.evaluate(() => localStorage.removeItem("cart_items"));
    await page.reload();
    await expect(cartButton(page)).toBeVisible({ timeout: 15_000 });
  });

  test("add product to cart from product detail page", async ({ page }) => {
    await openInStockProduct(page);

    // Find and click "Add to cart" button
    const addToCartBtn = page.locator("button").filter({ hasText: /səbətə|cart|корзин/i }).first();
    await expect(addToCartBtn).toBeVisible({ timeout: 10_000 });
    await addToCartBtn.click();

    // Cart drawer should open (or badge should update)
    // Look for cart badge showing "1"
    const cartBadge = page.locator('[aria-label="Cart"] span, [aria-label="Səbət"] span, [aria-label="Корзина"] span, [aria-label="Close cart"], [aria-label="Səbəti bağla"], [aria-label="Закрыть корзину"]').first();
    await expect(cartBadge).toBeVisible({ timeout: 5_000 });
  });

  test("cart drawer shows item details", async ({ page }) => {
    // Navigate to a product and add it
    await openInStockProduct(page);
    // This is a client-side (wouter) route change, not a real navigation, so
    // Playwright's load-state tracking never resets here — waitForLoadState
    // is a no-op and resolves instantly, well before ProductPage's async
    // Supabase fetch + render finishes. Reading h1 right after can still see
    // the previous page's h1 (e.g. the listing page's own "Bütün məhsullar"
    // heading). Wait for the add-to-cart button instead: it only renders once
    // the real product data has loaded, by which point the real h1 is in
    // place too (same render).
    const addToCartBtn = page.locator("button").filter({ hasText: /səbətə|cart|корзин/i }).first();
    await expect(addToCartBtn).toBeVisible({ timeout: 15_000 });

    // Get product title for verification
    const productTitle = await page.locator("h1").textContent();

    expect(productTitle?.trim()).toBeTruthy();

    // Add to cart, then open the drawer from the header
    await addToCartBtn.click();
    await expectCartCount(page, 1);
    await cartButton(page).click();

    const drawer = cartDrawer(page);
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText(productTitle!.trim().slice(0, 20));
    await expect(drawer.getByText("AZN").first()).toBeVisible();
  });

  test("quantity controls in cart drawer work", async ({ page }) => {
    // Add a product first
    await openInStockProduct(page);

    const addToCartBtn = addToCartButton(page);
    await expect(addToCartBtn).toBeVisible({ timeout: 15_000 });
    await addToCartBtn.click();
    await expectCartCount(page, 1);

    // Open the drawer; the product page has its own stepper, so scope to the drawer
    await cartButton(page).click();
    const drawer = cartDrawer(page);
    await expect(drawer).toBeVisible();
    await drawer.getByRole("button", { name: "Miqdarı artır" }).first().click();

    await expectCartCount(page, 2);
  });

  test("cart persists after page navigation", async ({ page }) => {
    // Add a product
    await openInStockProduct(page);

    const addToCartBtn = addToCartButton(page);
    await expect(addToCartBtn).toBeVisible({ timeout: 15_000 });
    await addToCartBtn.click();
    await expectCartCount(page, 1);

    // Navigate away (a full page load): the cart is restored from localStorage
    await page.goto("/az");
    await expectCartCount(page, 1);
  });
});
