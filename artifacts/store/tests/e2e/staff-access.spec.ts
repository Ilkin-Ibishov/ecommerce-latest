import { test, expect, type Page } from "@playwright/test";
import { STAFF_STATE } from "../helpers/admin-auth";

/**
 * E2E: Staff Access and Permission Boundaries
 *
 * Verifies that a staff user (+994550000002 bypass phone):
 * - Signs in via phone OTP
 * - Lands on /admin/counter when visiting /admin
 * - Sees only staff-permitted modules (counter, orders, inventory, since S9)
 * - Cannot see admin-only navigation items (Users, Settings)
 * - Is blocked by the access guard when attempting to reach admin-only routes directly
 */

// The staff session saved by auth.setup.ts: one OTP sign-in per run, not one per test (parallel
// sign-ins of the same phone were flaky).
test.use({ storageState: STAFF_STATE });

// The sidebar is the nav named "Shop admin"; the phone bar is a different nav, so scoping avoids strict-mode clashes.
const sidebar = (page: Page) => page.getByRole("navigation", { name: "Shop admin" });

test.describe("Staff Access Controls", () => {
  test.beforeEach(async ({ page }) => {
    // Non-till page opens with the sidebar shown by default (#616).
    await page.goto("/admin/orders");
    await expect(sidebar(page).getByRole("link", { name: "Counter" })).toBeVisible({ timeout: 30000 });
  });

  test("/admin lands on the counter page", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/counter/, { timeout: 10000 });
  });

  test("counter opens with the sidebar hidden and the toggle brings it back", async ({ page }) => {
    await page.goto("/admin/counter");
    const showButton = page.getByRole("button", { name: "Show menu" });
    await expect(showButton).toBeVisible({ timeout: 30000 });
    await expect(sidebar(page)).toBeHidden();
    await showButton.click();
    await expect(sidebar(page).getByRole("link", { name: "Counter" })).toBeVisible({ timeout: 10000 });
  });

  test("shows counter and inventory entries in sidebar", async ({ page }) => {
    const nav = sidebar(page);
    await expect(nav.getByRole("link", { name: "Counter" })).toBeVisible({ timeout: 10000 });
    await expect(nav.getByRole("link", { name: "Inventory" })).toBeVisible({ timeout: 10000 });
  });

  test("shows Orders but not Users or Settings in navigation", async ({ page }) => {
    const nav = sidebar(page);
    // BA-1 (rbac-v1): the Seller holds reviews.moderate, so the Customers module shows with its Reviews tab only;
    // the customer list (customers.view) stays closed.
    await expect(nav.getByRole("link", { name: "Customers" })).toHaveAttribute("href", "/admin/comments", { timeout: 10000 });
    // S9: sellers open orders to type phone orders, log calls, mark transfers and edit before a courier.
    await expect(nav.getByRole("link", { name: "Orders" })).toBeVisible({ timeout: 10000 });
    await expect(nav.getByRole("link", { name: "Settings" })).not.toBeVisible();
  });

  test("shows access denied panel when navigating directly to admin-only pages", async ({ page }) => {
    await page.goto("/admin/users");
    // Should display access denied panel rather than the users table
    await expect(page.getByText("This section is for administrators only")).toBeVisible({ timeout: 10000 });
    await expect(page.locator("table")).not.toBeVisible();
  });

  test("AC4: the tab row hides owner-only tabs", async ({ page }) => {
    const tabRow = page.getByRole("navigation", { name: "Section pages" }).locator("visible=true");
    await page.goto("/admin/inventory");
    await expect(tabRow.getByRole("link", { name: "Stock on hand" })).toBeVisible({ timeout: 20000 });
    await expect(tabRow.getByRole("link", { name: "What to reorder" })).toHaveCount(0);

    await page.goto("/admin/cash");
    await expect(tabRow.getByRole("link", { name: "Cash in the till" })).toBeVisible({ timeout: 20000 });
    await expect(tabRow.getByRole("link", { name: "Summary" })).toHaveCount(0);
    await expect(tabRow.getByRole("link", { name: "Profit report" })).toHaveCount(0);

    await page.goto("/admin/reports");
    await expect(page.getByText("This section is for administrators only")).toBeVisible({ timeout: 10000 });
  });

  test("opens Notifications from the bell and staff links resolve to pages staff can open", async ({ page }) => {
    // NAV-1: Notifications left the menu; the bell in the top bar (name starts "Notifications") opens it.
    const notifLink = page.getByRole("link", { name: /^Notifications/ });
    await expect(notifLink).toBeVisible({ timeout: 10000 });

    await notifLink.click();
    await expect(page).toHaveURL(/\/admin\/notifications/, { timeout: 10000 });

    // Verify both staff links resolve to pages staff can open
    await page.goto("/admin/inventory?filter=low_stock");
    await expect(page).toHaveURL(/\/admin\/inventory\?filter=low_stock/, { timeout: 10000 });
    await expect(page.getByText("This section is for administrators only")).not.toBeVisible();

    await page.goto("/admin/reservations");
    await expect(page).toHaveURL(/\/admin\/reservations/, { timeout: 10000 });
    await expect(page.getByText("This section is for administrators only")).not.toBeVisible();
  });
});
