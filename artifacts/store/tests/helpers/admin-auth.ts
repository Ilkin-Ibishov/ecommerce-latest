import { expect, type Page } from "@playwright/test";
import path from "node:path";

/**
 * Saved admin session for E2E. `tests/e2e/auth.setup.ts` signs in once per run and writes it
 * here; admin specs load it with `test.use({ storageState: ADMIN_STATE })`. Contains live
 * tokens — the `.auth/` folder is git-ignored.
 */
export const ADMIN_STATE = path.join(import.meta.dirname, "..", "e2e", ".auth", "admin.json");

/**
 * The admin defaults to Azerbaijani, but the E2E specs assert English labels. Pin the stored
 * admin locale to "en" before the first page load so it lands in the saved storage state too.
 */
async function pinEnglishAdmin(page: Page): Promise<void> {
  await page.addInitScript(() => {
    try { localStorage.setItem("admin-locale", "en"); } catch { /* storage unavailable */ }
  });
}

/**
 * Open /admin and sign in with the test admin phone if the auth gate shows. With a saved
 * session the gate never shows and this only waits for the dashboard, so it stays a safe
 * fallback if the session has expired.
 */
export async function loginAsAdmin(page: Page): Promise<void> {
  await pinEnglishAdmin(page);
  await page.goto("/admin");

  // Wait for EITHER the auth gate or the dashboard, rather than networkidle (the admin SPA
  // keeps connections open, so networkidle may never fire).
  const authGate = page.getByText("Admin Access Required");
  const dashboard = page.getByRole("heading", { name: "Dashboard" });
  await expect(authGate.or(dashboard).first()).toBeVisible({ timeout: 30000 });

  if (!(await authGate.isVisible().catch(() => false))) return;

  await page.getByRole("button", { name: "Sign In with Phone" }).click();

  // Locale-agnostic selectors: the admin panel renders in its stored locale (pinned to "en"
  // by pinEnglishAdmin above), so the LoginModal labels are not Azerbaijani. The phone/OTP
  // inputs use fixed placeholders and each modal step has exactly one submit button.
  const phoneInput = page.getByPlaceholder("+994 XX XXX XX XX");
  await expect(phoneInput).toBeVisible({ timeout: 15000 });
  await phoneInput.fill("+994550000001");
  await page.locator('button[type="submit"]').click();

  const otpInput = page.getByPlaceholder("------");
  await expect(otpInput).toBeVisible({ timeout: 15000 });
  await otpInput.fill("999999");
  await page.locator('button[type="submit"]').click();

  await expect(dashboard).toBeVisible({ timeout: 20000 });
}

/** Saved staff session (`+994550000002`, `staff` on the test project), written by auth.setup.ts. */
export const STAFF_STATE = path.join(import.meta.dirname, "..", "e2e", ".auth", "staff.json");

/** Sign in as the test staff member; a staff user opening /admin lands on the counter. */
export async function loginAsStaff(page: Page): Promise<void> {
  await pinEnglishAdmin(page);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Sign In with Phone" }).click();
  const phoneInput = page.getByPlaceholder("+994 XX XXX XX XX");
  await expect(phoneInput).toBeVisible({ timeout: 15000 });
  await phoneInput.fill("+994550000002");
  await page.locator('button[type="submit"]').click();
  const otpInput = page.getByPlaceholder("------");
  await expect(otpInput).toBeVisible({ timeout: 15000 });
  await otpInput.fill("999999");
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/admin\/counter/, { timeout: 20000 });
}
