import { test, expect, type Page } from "@playwright/test";
import { ADMIN_STATE, STAFF_STATE, loginAsAdmin } from "../helpers/admin-auth";

/**
 * E2E: NAV-1 admin modules menu (AC2, AC5, AC8, AC9). The admin UI is pinned to English by loginAsAdmin;
 * the staff session is pinned the same way. Labels come from messages/en/admin/layout.ts.
 */
const sidebar = (page: Page) => page.getByRole("navigation", { name: "Shop admin" });
const bell = (page: Page) => page.getByRole("link", { name: /^Notifications/ });
const PHONE = { width: 390, height: 844 };

test.describe("Owner", () => {
  test.use({ storageState: ADMIN_STATE });
  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
  });

  test("AC2: desktop sidebar lists the modules in order, Settings after them, no Notifications item", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/admin");
    const links = sidebar(page).getByRole("link");
    await expect(links.first()).toBeVisible({ timeout: 30000 });
    const names = (await links.allTextContents()).map((n) => n.trim());
    const order = ["Today", "Counter", "Orders", "Products", "Inventory", "Money", "Customers", "Storefront", "Team", "Settings"];
    expect(order.map((o) => names.findIndex((n) => n.startsWith(o)))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(names.some((n) => n.startsWith("Notifications"))).toBe(false);
    await expect(sidebar(page).getByRole("link", { name: "Today" })).toHaveAttribute("aria-current", "page");
  });

  test("AC5: the bell is on desktop and phone and opens Notifications", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/admin");
    await expect(bell(page)).toBeVisible({ timeout: 30000 });
    await bell(page).click();
    await expect(page).toHaveURL(/\/admin\/notifications/);

    await page.setViewportSize(PHONE);
    await page.goto("/admin");
    await expect(bell(page)).toBeVisible({ timeout: 30000 });
    await bell(page).click();
    await expect(page).toHaveURL(/\/admin\/notifications/);
  });

  test("AC8: phone bar shows Today, Orders, Money; the More sheet lists the rest with tab subtitles, Settings last", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto("/admin");
    const bar = page.getByRole("navigation", { name: "Main menu" });
    for (const name of ["Today", "Orders", "Money"]) await expect(bar.getByRole("link", { name })).toBeVisible({ timeout: 30000 });
    await page.getByRole("button", { name: "Open menu" }).click();
    const sheet = page.getByRole("dialog", { name: "Shop admin" });
    const products = sheet.getByRole("link", { name: /^Products/ });
    await expect(products).toBeVisible();
    await expect(products).toContainText("Categories");
    await expect(sheet.getByRole("link", { name: /^Orders/ })).toBeHidden();
    const rows = sheet.getByRole("link");
    await expect(rows.last()).toContainText("Settings");
    await expect(rows.last()).toContainText("Shop");
  });

  test("AC10: Back from a tab returns to the previous tab", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/admin/receipts");
    const tabRow = page.getByRole("navigation", { name: "Section pages" }).locator("visible=true");
    await expect(tabRow.getByRole("link", { name: "Goods in" })).toHaveAttribute("aria-current", "page", { timeout: 30000 });
    await tabRow.getByRole("link", { name: "Suppliers" }).click();
    await expect(page).toHaveURL(/\/admin\/suppliers/);
    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/receipts$/);
    await expect(tabRow.getByRole("link", { name: "Goods in" })).toHaveAttribute("aria-current", "page");
  });

  test("AC9: Ctrl+K finds a tab by its name and opens it", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/admin");
    await expect(sidebar(page)).toBeVisible({ timeout: 30000 });
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox", { name: "Quick jump" }).fill("Stock counts");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/admin\/stocktakes/);
  });
});

test.describe("Seller", () => {
  test.use({ storageState: STAFF_STATE });

  test("AC8: phone bar shows Counter, Orders, Cash", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto("/admin/counter");
    const bar = page.getByRole("navigation", { name: "Main menu" });
    for (const name of ["Counter", "Orders", "Cash"]) await expect(bar.getByRole("link", { name })).toBeVisible({ timeout: 30000 });
  });
});
