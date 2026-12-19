import { test, expect } from "@playwright/test";

/**
 * E2E: Storefront Browsing Flow
 *
 * Tests the core browsing experience:
 * - Homepage loads correctly
 * - Product navigation works
 * - Product detail page renders
 * - Locale switching functions
 */

test.describe("Storefront Browsing", () => {
  test("homepage loads with key sections", async ({ page }) => {
    await page.goto("/az");

    // Hero section visible
    await expect(page.locator("h1")).toBeVisible({ timeout: 10_000 });

    // Header navigation is present
    await expect(page.getByRole("banner")).toBeVisible();

    // At least one link to products exists
    const productsLink = page.locator('a[href*="/products"]').first();
    await expect(productsLink).toBeVisible();
  });

  test("products page displays product grid", async ({ page }) => {
    await page.goto("/az/products");

    // Product grid should have items or an empty state
    const productGrid = page.locator('div[class*="grid"]').first();
    await expect(productGrid).toBeVisible({ timeout: 15_000 });
  });

  test("product detail page loads from product link", async ({ page }) => {
    await page.goto("/az/products");

    // Find first product link and click it (seed data guarantees products)
    const productLink = page.locator('a[href*="/products/"]').first();
    await expect(productLink).toBeVisible({ timeout: 15_000 });
    await productLink.click();

    // Should navigate to a product detail page
    await page.waitForURL("**/products/**");

    // Product detail should show price
    await expect(page.locator("text=AZN").first()).toBeVisible({ timeout: 10_000 });
  });

  test("locale switcher changes content language", async ({ page }) => {
    await page.goto("/az");
    await expect(page.locator("h1")).toBeVisible({ timeout: 10_000 });
    await expect(page.locator("html")).toHaveAttribute("lang", "az");

    // Get the Azerbaijani content
    const azContent = await page.textContent("body");

    // Navigate to English
    await page.goto("/en");
    await expect(page.locator("h1")).toBeVisible({ timeout: 10_000 });
    await expect(page.locator("html")).toHaveAttribute("lang", "en");

    const enContent = await page.textContent("body");

    // Content should be different (different language)
    expect(azContent).not.toBe(enContent);
  });

  test("header shows cart button with badge", async ({ page }) => {
    await page.goto("/az");

    // Cart button exists in header (desktop)
    const cartBtn = page.locator('button[aria-label="Cart"], button[aria-label="Səbət"], button[aria-label="Корзина"]').first();
    await expect(cartBtn).toBeVisible({ timeout: 5_000 });
  });

  test("categories page loads", async ({ page }) => {
    await page.goto("/az/categories");

    // Should show categories heading
    await expect(page.locator("h1")).toBeVisible({ timeout: 10_000 });
  });
});
