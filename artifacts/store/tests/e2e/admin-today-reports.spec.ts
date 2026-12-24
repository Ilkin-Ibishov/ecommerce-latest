import { test, expect } from "@playwright/test";
import { ADMIN_STATE, STAFF_STATE, loginAsAdmin } from "../helpers/admin-auth";

/**
 * E2E: Bu gün (/admin) and Sifarişlər › Hesabat (/admin/reports), NAV-1.
 * AC6: the owner's Today shows the three tiles, the queue and the reports link, and no table or 7D picker.
 * AC7: the owner's Reports shows the period picker and the basket figure.
 * A seller is turned away from Reports with the admin-only panel.
 */

test.describe("Today and Reports (owner)", () => {
  test.use({ storageState: ADMIN_STATE });

  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
  });

  test("Today shows the three tiles, the queue and the reports link, with no table or 7D picker", async ({ page }) => {
    await page.goto("/admin");
    await expect(page.getByText("Sales today")).toBeVisible({ timeout: 20000 });
    await expect(page.getByText("Sales", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Low stock", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Waiting for you" })).toBeVisible();
    await expect(page.getByRole("link", { name: "All numbers and reports →" })).toBeVisible();
    await expect(page.locator("table")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "7 days", exact: true })).toHaveCount(0);
  });

  test("Reports shows the 7 and 30 days picker and the average basket", async ({ page }) => {
    await page.goto("/admin/reports");
    await expect(page.getByRole("button", { name: "7 days", exact: true })).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole("button", { name: "30 days", exact: true })).toBeVisible();
    await expect(page.getByText("Average basket")).toBeVisible();
  });
});

test.describe("Reports access (seller)", () => {
  test.use({ storageState: STAFF_STATE });

  test("a seller sees the admin-only panel on Reports", async ({ page }) => {
    await page.goto("/admin/reports");
    await expect(page.getByText("This section is for administrators only")).toBeVisible({ timeout: 20000 });
  });
});
