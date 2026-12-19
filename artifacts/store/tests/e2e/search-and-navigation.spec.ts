import { test, expect } from "@playwright/test";

/**
 * E2E: Search and Navigation
 *
 * Tests search functionality and site navigation:
 * - Search bar finds products
 * - No results state is handled gracefully
 * - Header/footer navigation links work
 * - 404 handling for non-existent pages
 */

test.describe("Search and Navigation", () => {
  test("search returns results for valid query", async ({ page }) => {
    // English: scripts/seed-test-data.ts seeds the product titles in English only.
    await page.goto("/en");

    // The inline header search (md and up) submits to /en/search?q=… on Enter
    const searchInput = page.getByRole("banner").getByRole("searchbox");
    await expect(searchInput).toBeVisible({ timeout: 10_000 });
    await searchInput.fill("Test Product");
    await searchInput.press("Enter");

    await expect(page).toHaveURL(/\/en\/search\?q=Test(%20|\+)Product/);
    await expect(page.getByRole("main").getByText(/Test Product 1/).first()).toBeVisible({ timeout: 10_000 });
  });

  test("search handles empty results gracefully", async ({ page }) => {
    await page.goto("/az/search?q=xyznonexistentproduct123");

    // Should show a friendly no-results message, not an error
    const noResults = page.locator("text=/tapmadıq|tapılmadı|found nothing|no results|не нашли|не найден/i");
    await expect(noResults.first()).toBeVisible({ timeout: 10_000 });
    const body = await page.textContent("body");
    expect(body).not.toContain("500");
    expect(body).not.toContain("Internal Server Error");
  });

  test("non-existent product shows 404 page", async ({ page }) => {
    await page.goto("/az/products/this-product-does-not-exist-xyz");

    // Should show product not found message
    const notFoundText = page.locator("text=/tapılmadı|not found|не найден/i");
    await expect(notFoundText.first()).toBeVisible({ timeout: 10_000 });

    // Should have a link back to products
    const backLink = page.locator("a[href*='/products']").first();
    await expect(backLink).toBeVisible();
  });

  test("header navigation links are functional", async ({ page }) => {
    await page.goto("/az");

    // Find navigation links in header
    const header = page.getByRole("banner");
    const firstLink = header.locator("a[href*='/az/']").first();
    await expect(firstLink).toBeVisible({ timeout: 10_000 });

    // Click the first nav link and verify navigation
    const href = await firstLink.getAttribute("href");
    expect(href).toBeTruthy();
    await firstLink.click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(href!.split("?")[0]);
  });

  test("footer contains expected links", async ({ page }) => {
    await page.goto("/az");

    // Footer should exist
    const footer = page.locator("footer");
    await expect(footer).toBeVisible();

    // Footer should contain contact or policy links
    await expect(footer.locator("a").first()).toBeVisible();
  });

  test("CMS page loads correctly", async ({ page }) => {
    // Navigate to a known system page
    await page.goto("/az/page/delivery");

    // Should either show page content or a proper 404 (not a crash)
    await expect(page.getByRole("main")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole("main")).not.toBeEmpty();
    const body = await page.textContent("body");
    expect(body).not.toContain("500");
    expect(body).not.toContain("Internal Server Error");
    expect(body?.length).toBeGreaterThan(50); // Has meaningful content
  });
});
