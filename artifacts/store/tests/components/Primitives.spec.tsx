import { test, expect } from "@playwright/experimental-ct-react";
import { PrimitivesHarness } from "./harness/PrimitivesHarness";

// Slice P: the primitives in a real browser (keyboard focus, computed sizes), which jsdom cannot show.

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

test("touch controls are at least 48 px tall with 16 px text; the dense input keeps the admin size", async ({
  mount,
  page,
}) => {
  await mount(<PrimitivesHarness />);
  const touch = page.getByLabel("Tendered");
  const touchBox = await touch.boundingBox();
  expect(touchBox?.height ?? 0).toBeGreaterThanOrEqual(48);
  expect(await touch.evaluate((el) => getComputedStyle(el).fontSize)).toBe("16px");
  const radioBox = await page.getByRole("radio", { name: "Cash" }).boundingBox();
  expect(radioBox?.height ?? 0).toBeGreaterThanOrEqual(48);
  const dense = page.getByLabel("Dense");
  expect(await dense.evaluate((el) => getComputedStyle(el).fontSize)).toBe("14px");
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
