import { test, expect, type Page } from "@playwright/test";
import { ADMIN_STATE, loginAsAdmin } from "../helpers/admin-auth";

/**
 * E2E: Admin Panel
 *
 * Tests the admin panel pages with phone OTP authentication.
 * Covers: Dashboard, Products, Inventory, Orders, Coupons,
 * Categories, Audit Log, Comments, Settings.
 *
 * Note: avoid `waitForLoadState("networkidle")` — the admin SPA keeps
 * connections open (auth/session, polling), so networkidle frequently never
 * fires and the wait burns the full timeout. We rely on web-first assertions
 * (`expect(locator).toBeVisible()`), which auto-wait for the relevant element.
 */

test.describe("Admin Panel", () => {
  // The session saved by auth.setup.ts: no OTP sign-in per test.
  test.use({ storageState: ADMIN_STATE });

  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
  });

  test.describe("Dashboard", () => {
    test("shows KPI cards with revenue and order data", async ({ page }) => {
      await page.goto("/admin/reports");
      await expect(page.getByText("Sales", { exact: true }).first()).toBeVisible();
      await expect(page.getByText("Orders").first()).toBeVisible();
      await expect(page.getByText("Average basket")).toBeVisible();
      await expect(page.getByText("AZN").first()).toBeVisible();
    });

    test("date range selector changes displayed data", async ({ page }) => {
      await page.goto("/admin/reports");
      const btn7d = page.getByRole("button", { name: "7 days", exact: true });
      await btn7d.click();
      await expect(btn7d).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByText("Last 7 days").first()).toBeVisible({ timeout: 10000 });
    });

    test("low stock alert is not on Today (the queue carries it)", async ({ page }) => {
      await page.goto("/admin");
      await expect(page.getByText("Sales today")).toBeVisible({ timeout: 20000 });
      await expect(page.getByRole("button", { name: "7 days", exact: true })).toHaveCount(0);
      await expect(page.getByText("Low Stock Alert")).toHaveCount(0);
    });
  });

  test.describe("Products Page", () => {
    test.beforeEach(async ({ page }) => {
      await page.goto("/admin/products");
      await expect(page.getByRole("heading", { name: "Products" })).toBeVisible({ timeout: 20000 });
    });

    test("displays product list", async ({ page }) => {
      const tableRows = page.locator("table tbody tr");
      await expect(tableRows.first()).toBeVisible({ timeout: 10000 });
    });

    test("search filters products", async ({ page }) => {
      const searchInput = page.getByPlaceholder("Search products…");
      await searchInput.fill("samsung");
      const countText = page.locator("text=/\\d+ product/");
      await expect(countText).toBeVisible({ timeout: 10000 });
    });

    test("sortable columns toggle sort direction", async ({ page }) => {
      await page.locator("th").filter({ hasText: "Price" }).click();
      await expect(page).toHaveURL(/sort=price/, { timeout: 10000 });
    });

    test("bulk selection shows action bar", async ({ page }) => {
      // Every product row has a checkbox (ProductRow.tsx) and the seed data guarantees rows.
      const firstCheckbox = page.locator("table tbody tr input[type=checkbox]").first();
      await expect(firstCheckbox).toBeVisible({ timeout: 10_000 });
      await firstCheckbox.check();
      await expect(page.getByText("1 selected")).toBeVisible();
      await expect(page.getByText("Bulk Price")).toBeVisible();
    });

    test("category filter is available", async ({ page }) => {
      const categorySelect = page.locator("select").filter({ hasText: "All categories" });
      await expect(categorySelect).toBeVisible();
    });
  });

  test.describe("Inventory Page", () => {
    // The summary cards and the filter chips carry the same words: the chip
    // "Out of Stock" is identical to the card label and "Low Stock (<10)"
    // contains "Low Stock". The chips render while the data is still loading,
    // so a page-wide getByText was satisfied by a chip and this block ran
    // against the loading skeleton; once the cards arrived the same locator
    // matched two elements. Both assertions are scoped to the cards' own
    // container instead, which exists only in the loaded branch.
    const summary = (page: Page) => page.getByTestId("inventory-summary");

    test.beforeEach(async ({ page }) => {
      await page.goto("/admin/inventory");
      await expect(summary(page)).toBeVisible({ timeout: 20000 });
    });

    test("displays summary cards", async ({ page }) => {
      await expect(summary(page).getByText("Out of stock")).toBeVisible();
      await expect(summary(page).getByText("Running low", { exact: true })).toBeVisible();
      await expect(summary(page).getByText("Enough", { exact: true })).toBeVisible();
    });

    test("search filters inventory", async ({ page }) => {
      const searchInput = page.getByPlaceholder(/Name, code or brand/i);
      await expect(searchInput).toBeVisible();
      await searchInput.fill("iphone");
      const rows = page.locator("table tbody tr");
      await expect(rows.first()).toBeVisible({ timeout: 10000 });
    });

    test("sortable columns work", async ({ page }) => {
      await page.locator("th").filter({ hasText: "On shelf" }).click();
      await expect(page.locator("th").filter({ hasText: "On shelf" }).locator("svg")).toBeVisible();
    });

    test("CSV export button exists", async ({ page }) => {
      await expect(page.getByRole("button", { name: /Export CSV/i })).toBeVisible();
    });

    test("inline stock editing", async ({ page }) => {
      // StockCell's edit button (owner, single-variant product); Escape cancels without saving.
      const editButton = page.getByTitle(/^Click to change the number on the shelf/).first();
      await expect(editButton).toBeVisible({ timeout: 20000 });
      await editButton.click();
      const input = page.getByTitle("Physical on-hand quantity");
      await expect(input).toBeVisible();
      await input.press("Escape");
      await expect(input).toHaveCount(0);
      await expect(editButton).toBeVisible();
    });
  });

  test.describe("Orders Page", () => {
    test("displays orders list", async ({ page }) => {
      await page.goto("/admin/orders");
      await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible({ timeout: 20000 });
    });
  });

  test.describe("Coupons Page", () => {
    test("displays coupons and new coupon button", async ({ page }) => {
      await page.goto("/admin/coupons");
      await expect(page.getByRole("heading", { name: "Customers" })).toBeVisible({ timeout: 20000 });
      await expect(page.getByRole("button", { name: /New Coupon/i })).toBeVisible();
    });
  });

  test.describe("Categories Page", () => {
    test("displays categories table", async ({ page }) => {
      await page.goto("/admin/categories");
      await expect(page.getByRole("heading", { name: "Products" })).toBeVisible({ timeout: 20000 });
      await expect(page.locator("table")).toBeVisible();
    });
  });

  test.describe("Audit Log Page", () => {
    test("displays audit log with filter controls", async ({ page }) => {
      await page.goto("/admin/audit");
      await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible({ timeout: 20000 });
      // Redesign (2026-12-24): search, Who / Topic / When, and the date inputs appear after "Pick dates".
      await expect(page.getByRole("searchbox", { name: "Search" })).toBeVisible();
      await expect(page.locator("select").filter({ hasText: "All topics" })).toBeVisible();
      const when = page.locator("select").filter({ hasText: "Any time" });
      await expect(when).toBeVisible();
      await when.selectOption("custom");
      await expect(page.locator("input[type=date]").first()).toBeVisible();
    });
  });

  test.describe("Comments Page", () => {
    test("displays the review tabs", async ({ page }) => {
      await page.goto("/admin/comments");
      await expect(page.getByRole("heading", { name: "Customers" })).toBeVisible({ timeout: 20000 });
      // S12c: one list at a time, under tabs waiting / approved / hidden.
      await expect(page.getByRole("tab", { name: "Pending Approval" })).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("heading", { name: /Pending Approval \(\d+\)/ })).toBeVisible();
      await page.getByRole("tab", { name: "Approved" }).click();
      await expect(page.getByRole("heading", { name: /Approved \(\d+\)/ })).toBeVisible();
      await expect(page.getByRole("tab", { name: "Hidden" })).toBeVisible();
    });
  });

  test.describe("Settings Page", () => {
    test("loads settings page with branding tab", async ({ page }) => {
      await page.goto("/admin/settings");
      await expect(page.getByRole("button", { name: /Branding/i })).toBeVisible({ timeout: 20000 });
    });
  });
});
