import { test, expect } from "@playwright/experimental-ct-react";
import StorefrontHeader from "@/components/storefront/Header";
import { CartProvider } from "@/lib/cart/context";
import { SettingsProvider } from "@/lib/settings/context";
import { I18nProvider } from "@/lib/i18n/context";
import { Router } from "wouter";

test("desktop nav visible", async ({ mount, page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });

  const component = await mount(
    <CartProvider>
      <Router>
        <SettingsProvider>
          <I18nProvider locale="az">
            <StorefrontHeader locale="az" />
          </I18nProvider>
        </SettingsProvider>
      </Router>
    </CartProvider>,
  );

  // Scope assertions to the <header> element (excludes MobileBottomNav)
  const header = component.locator("header").first(); // the site header; the cart drawer has its own <header>

  // Logo link to the storefront home is visible (logo renders as either an
  // <img> when a logo_url is configured, or the store name text otherwise).
  await expect(header.locator('a[href="/az"]').first()).toBeVisible();

  // Desktop nav links visible (within the header's <nav> element)
  const desktopNav = header.locator("nav");
  await expect(desktopNav.getByRole("link", { name: "Məhsullar" })).toBeVisible();
  await expect(desktopNav.getByRole("link", { name: "Kateqoriyalar" })).toBeVisible();

  // Cart icon button visible
  await expect(header.getByRole("button", { name: /Səbət/ })).toBeVisible();
});

test("mobile menu toggle", async ({ mount, page }) => {
  await page.setViewportSize({ width: 640, height: 768 });

  const component = await mount(
    <CartProvider>
      <Router>
        <SettingsProvider>
          <I18nProvider locale="az">
            <StorefrontHeader locale="az" />
          </I18nProvider>
        </SettingsProvider>
      </Router>
    </CartProvider>,
  );

  // Scope to the <header> element (excludes MobileBottomNav)
  const header = component.locator("header").first(); // the site header; the cart drawer has its own <header>

  // Design D: the menu is a full-height drawer (a dialog in a portal, outside <header>), so it
  // is not in the page until the hamburger opens it.
  const drawer = page.getByRole("dialog", { name: "Menyu" });
  await expect(drawer).toHaveCount(0);

  // The hamburger is "lg:hidden" — visible below 1024px.
  const hamburger = header.getByRole("button", { name: /Menyunu aç/ });
  await expect(hamburger).toHaveAttribute("aria-expanded", "false");
  await hamburger.click();

  // After clicking, the drawer opens with the shop's links.
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("link", { name: "Bütün məhsullar" })).toBeVisible();
  await expect(drawer.getByRole("link", { name: "Kateqoriyalar" }).first()).toBeVisible();

  // Escape closes it again.
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(hamburger).toHaveAttribute("aria-expanded", "false");
});
