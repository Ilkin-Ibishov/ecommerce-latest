import { test, expect, type Page } from "@playwright/test";
import { ADMIN_STATE, loginAsAdmin } from "../helpers/admin-auth";

/**
 * E2E: NAV-1 module header. English labels (the admin locale is pinned to "en").
 * Sidebar nav "Shop admin", tab row "Section pages" (the desktop and phone rows share the label; only one is visible).
 */
test.describe("Admin module header", () => {
  test.use({ storageState: ADMIN_STATE });

  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
  });

  async function expectCurrentInBoth(page: Page, path: string, tabName: string, moduleName: string) {
    await page.goto(path);
    const sidebar = page.getByRole("navigation", { name: "Shop admin" }).first();
    await expect(sidebar.getByRole("link", { name: moduleName }).first()).toHaveAttribute("aria-current", "page", { timeout: 20000 });
    const tabRow = page.getByRole("navigation", { name: "Section pages" }).locator("visible=true");
    await expect(tabRow.getByRole("link", { name: tabName })).toHaveAttribute("aria-current", "page");
  }

  test("AC3: module and tab are current on a tab route", async ({ page }) => {
    await expectCurrentInBoth(page, "/admin/receipts", "Goods in", "Inventory");
  });

  test("AC3: Debts belongs to Money, not the till", async ({ page }) => {
    // Pul v2: the debt list is a page under "To collect".
    await expectCurrentInBoth(page, "/admin/counter/debts", "To collect", "Money");
  });

  test("AC3: a gift box detail page keeps its tab current", async ({ page }) => {
    // The header is route-based, so an id that does not exist is enough (the seed creates no gift box).
    // That page is a not-found screen with no h1 of its own, and the module header adds none on a detail route.
    await expectCurrentInBoth(page, "/admin/gift-boxes/00000000-0000-4000-8000-000000000000", "Gift boxes", "Products");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
  });

  test("AC8: phone shows the chip row with the active chip on screen", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/inventory/reorder");
    const chips = page.getByRole("navigation", { name: "Section pages" }).locator("visible=true");
    const active = chips.locator('a[aria-current="page"]');
    await expect(active).toBeVisible({ timeout: 20000 });
    await expect(active).toBeInViewport();
    const box = await active.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(40);
  });
});
