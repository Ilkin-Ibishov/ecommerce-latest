import { test, expect } from "@playwright/experimental-ct-react";
import { ProductCardHarness } from "./harness/ProductCardHarness";

const sampleProduct = {
  slug: "test-product",
  title: "Wireless Headphones",
  price: 49.99,
  originalPrice: 79.99,
  image: null,
  isOnSale: false,
  isDealOfDay: false,
  stock: 10,
  locale: "az",
  rating: 4,
  ratingCount: 12,
  brand: "TechBrand",
  productId: "prod-001",
};

test("displays product name and price", async ({ mount }) => {
  const component = await mount(<ProductCardHarness {...sampleProduct} />);

  await expect(component.getByText("Wireless Headphones")).toBeVisible();
  await expect(component.getByText("49.99 AZN")).toBeVisible();
});

test("displays original price with strikethrough when on sale", async ({ mount }) => {
  const component = await mount(<ProductCardHarness {...sampleProduct} />);

  const originalPrice = component.getByText("79.99 AZN");
  await expect(originalPrice).toBeVisible();
  await expect(originalPrice).toHaveClass(/line-through/);
});

test("applies Tailwind CSS styles to the card", async ({ mount, page }) => {
  const component = await mount(<ProductCardHarness {...sampleProduct} />);

  // The ProductCard root is a wouter Link (renders as <a>) with Tailwind classes
  const card = page.locator(".product-card").first();
  await expect(card).toBeVisible();

  // Design D: the card has no border, fill or shadow; the 12 px radius sits on the card and its picture.
  await expect(card).toHaveClass(/rounded-xl/);
  await expect(card).not.toHaveClass(/\bborder\b/);
  await expect(card).not.toHaveClass(/bg-card/);
  await expect(card.locator("div.aspect-\\[4\\/5\\]")).toHaveClass(/overflow-hidden/);

  // Verify the title uses Tailwind typography classes
  const title = component.getByText("Wireless Headphones");
  await expect(title).toHaveClass(/font-medium/);
  await expect(title).toHaveClass(/text-sm/);
  await expect(title).toHaveClass(/line-clamp-2/);

  // The sample has an old price above the price, so it is on sale: design D shows the sale
  // price in red (destructive), semibold; the old price stays struck through.
  const priceEl = component.getByText("49.99 AZN");
  await expect(priceEl).toHaveClass(/text-destructive/);
  await expect(priceEl).toHaveClass(/font-semibold/);
});

test("regular price is ink when not on sale", async ({ mount }) => {
  const component = await mount(<ProductCardHarness {...sampleProduct} originalPrice={null} />);

  const priceEl = component.getByText("49.99 AZN");
  await expect(priceEl).toHaveClass(/text-foreground/);
  await expect(priceEl).toHaveClass(/font-semibold/);
});

test("renders heading as h3 by default and h2 when headingLevel=2", async ({ mount }) => {
  const defaultCard = await mount(<ProductCardHarness {...sampleProduct} />);
  await expect(defaultCard.getByRole("heading", { level: 3, name: "Wireless Headphones" })).toBeVisible();
  await defaultCard.unmount();

  const listingCard = await mount(<ProductCardHarness {...sampleProduct} headingLevel={2} />);
  await expect(listingCard.getByRole("heading", { level: 2, name: "Wireless Headphones" })).toBeVisible();
});
