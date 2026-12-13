import { test, expect } from "@playwright/experimental-ct-react";
import { PrimitivesHarness } from "./harness/PrimitivesHarness";

// Slice P: the primitives in a real browser (keyboard focus, Space, label clicks), which jsdom cannot show.
// No size checks: the CT build does not run Tailwind (no @tailwindcss/vite in ctViteConfig), so utility
// classes have no CSS here. Sizes are checked by class in src/__tests__/p-form-primitives.test.ts.

test("Tab enters the payment group at the selected option and arrows move it", async ({ mount, page }) => {
  await mount(<PrimitivesHarness />);
  await page.getByRole("button", { name: "before" }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("radio", { name: "Card" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Debt" })).toBeFocused();
  await expect(page.getByTestId("pay")).toHaveText("debt");
  await expect(page.getByRole("radio", { name: "Debt" })).toHaveAttribute("aria-checked", "true");
  // One tab stop: the next Tab leaves the group for the switch.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("switch", { name: "Allow debt" })).toBeFocused();
});

test("the switch toggles with Space and with a click on its label", async ({ mount, page }) => {
  await mount(<PrimitivesHarness />);
  const sw = page.getByRole("switch", { name: "Allow debt" });
  await sw.focus();
  await page.keyboard.press("Space");
  await expect(page.getByTestId("on")).toHaveText("true");
  await expect(sw).toHaveAttribute("aria-checked", "true");
  await page.getByText("Allow debt").click();
  await expect(page.getByTestId("on")).toHaveText("false");
});

test("clicking a field's label focuses its input, and the hint is its description", async ({ mount, page }) => {
  await mount(<PrimitivesHarness />);
  await page.getByText("Tendered").click();
  await expect(page.getByLabel("Tendered")).toBeFocused();
  await expect(page.getByLabel("Tendered")).toHaveAccessibleDescription("Cash given");
});

test("money uses tabular figures", async ({ mount, page }) => {
  await mount(<PrimitivesHarness />);
  const money = page.getByTestId("money");
  await expect(money).toHaveText("12.50 AZN");
  expect(await money.evaluate((el) => getComputedStyle(el).fontVariantNumeric)).toBe("tabular-nums");
});
