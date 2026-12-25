import { test, expect, type Page } from "@playwright/test";

// The checkout form, not the header's search form (it has its own input and submit button).
const checkoutForm = (page: Page) => page.locator("form").filter({ has: page.locator('input[type="tel"]') });

/**
 * E2E: Checkout Flow
 *
 * Tests the checkout form:
 * - Form validation shows inline errors
 * - Valid form submission flows
 * - Number confirmation before order placement
 * - Coupon code functionality
 */

test.describe("Checkout Flow", () => {
  test.beforeEach(async ({ page }) => {
    // Add a real product to the cart via the storefront's own add-to-cart button, so the
    // checkout page's server-side price/stock check (POST /api/products/prices) finds a real
    // row instead of emptying the cart.
    await page.goto("/az/products");
    const addToCartBtn = page.getByRole("button", { name: "Səbətə əlavə et" }).first();
    await expect(addToCartBtn).toBeVisible({ timeout: 15_000 });
    await addToCartBtn.click();
  });

  test("checkout page shows order summary", async ({ page }) => {
    await page.goto("/az/checkout");

    // Should show the checkout heading
    const heading = page.locator("h1");
    await expect(heading).toBeVisible({ timeout: 10_000 });

    // Should show the product from cart (scoped to checkout form so the closed CartDrawer is ignored)
    const orderItem = checkoutForm(page).locator("ul li").first();
    await expect(orderItem).toBeVisible({ timeout: 5_000 });

    // Should show the price
    await expect(checkoutForm(page).locator("text=AZN").first()).toBeVisible();
  });

  test("form validation shows errors for empty fields", async ({ page }) => {
    await page.goto("/az/checkout");

    // Click submit without filling form
    const submitBtn = checkoutForm(page).locator('button[type="submit"]');
    await expect(submitBtn).toBeVisible({ timeout: 10_000 });
    await submitBtn.click();

    // Should show validation error(s)
    // The form uses fieldErrors state to show red text beneath inputs
    const errorMessages = checkoutForm(page).locator("p.text-destructive");
    await expect(errorMessages.first()).toBeVisible({ timeout: 3_000 });
  });

  test("phone validation rejects invalid format", async ({ page }) => {
    await page.goto("/az/checkout");
    // The form is ready once the cart line from beforeEach is listed
    await expect(checkoutForm(page).locator("ul li").first()).toBeVisible({ timeout: 10_000 });

    // Fill name and address but invalid phone
    const nameInput = checkoutForm(page).locator("input").nth(0);
    const phoneInput = page.locator('input[type="tel"]');
    const addressInput = checkoutForm(page).locator("input").nth(2);

    await nameInput.fill("Test User");
    await phoneInput.fill("12345"); // invalid phone
    await addressInput.fill("Baku, Test Street");

    // Submit
    const submitBtn = checkoutForm(page).locator('button[type="submit"]');
    await submitBtn.click();

    // Should show phone validation error
    const phoneError = checkoutForm(page).locator("#checkout-phone-error");
    await expect(phoneError).toBeVisible({ timeout: 3_000 });
  });

  test("coupon code field shows error for invalid coupon", async ({ page }) => {
    await page.goto("/az/checkout");

    // CheckoutPage has no toggle to expand the coupon field — it's always
    // visible directly (see artifacts/store/src/pages/storefront/
    // CheckoutPage.tsx around line 244). A prior version of this test looked
    // for a toggle button first, matching "promo|kupon|code"; on the real
    // page that regex instead matched the (closed, off-screen) cart drawer's
    // own promo toggle, which Playwright reported as "visible" but could
    // never actually scroll into the viewport — timing out the whole test.
    const couponInput = checkoutForm(page).locator("#checkout-coupon");
    await expect(couponInput).toBeVisible({ timeout: 10_000 });

    // Enter invalid coupon code
    await couponInput.fill("INVALID_CODE_XYZ");
    await couponInput.press("Enter");

    // Should show error message for invalid coupon
    const errorText = checkoutForm(page).locator("#checkout-coupon-error");
    await expect(errorText).toBeVisible({ timeout: 5_000 });
  });

  test("checkout asks a signed-out customer to confirm the number with a code", async ({ page }) => {
    await page.goto("/az/checkout");
    // The form is ready once the cart line from beforeEach is listed
    await expect(checkoutForm(page).locator("ul li").first()).toBeVisible({ timeout: 10_000 });

    // Fill in valid form data
    const nameInput = checkoutForm(page).locator("input").nth(0);
    const phoneInput = page.locator('input[type="tel"]');
    const addressInput = checkoutForm(page).locator("input").nth(2);

    await nameInput.fill("Test User");
    await phoneInput.fill("+994501234567");
    await addressInput.fill("Baku, Narimanov, Test Street 12");

    // Submit form
    const submitBtn = checkoutForm(page).locator('button[type="submit"]');
    await submitBtn.click();

    // #588: the number is confirmed with a WhatsApp code in the same step; no password is asked first
    await expect(page.getByRole("dialog").getByTestId("login-otp")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole("dialog")).toContainText("+994501234567");
  });
});
