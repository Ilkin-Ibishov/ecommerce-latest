// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup, within } from "@testing-library/react";

vi.mock("@/lib/i18n/context");

import { OrderDetailsCard, type TrackedOrderItem } from "@/components/storefront/order/OrderDetailsCard";

afterEach(() => { cleanup(); });

function renderCard(items: TrackedOrderItem[]) {
  const order = {
    customer_name: "Aysel",
    delivery_address: "Nizami küç. 10",
    total_azn: 40,
    discount_azn: 0,
    delivery_fee_azn: 0,
    order_items: items,
  };
  return render(<OrderDetailsCard order={order as never} feeKnown />);
}

describe("#649: tracking page lines show the product picture and open its page", () => {
  it("links the picture and the name to the product page and shows the variant", () => {
    renderCard([{
      id: "i1", quantity: 2, line_total: 30, product_title_snapshot: "Kupa",
      variant_title_snapshot: "Qırmızı", product_slug: "kupa", image_url: "https://img.example/kupa.jpg",
    }]);
    const link = screen.getByRole("link", { name: /Kupa/ });
    expect(link.getAttribute("href")).toBe("/en/products/kupa");
    const img = within(link).getByRole("img", { name: "Kupa" });
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.getAttribute("src")).toContain("kupa.jpg");
    expect(within(link).getByText("Qırmızı")).toBeTruthy();
    expect(screen.getByText("30.00 AZN")).toBeTruthy();
  });

  it("still links a product with no pictures, with a placeholder instead of an image", () => {
    renderCard([{ id: "i1", quantity: 1, line_total: 5, product_title_snapshot: "Açarlıq", product_slug: "acarliq", image_url: null }]);
    const link = screen.getByRole("link", { name: /Açarlıq/ });
    expect(link.getAttribute("href")).toBe("/en/products/acarliq");
    expect(within(link).queryByRole("img")).toBeNull();
  });

  it("shows a product that no longer exists as plain text with no link", () => {
    renderCard([{ id: "i1", quantity: 1, line_total: 12, product_title_snapshot: "Silinmiş məhsul", product_slug: null, image_url: null }]);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("Silinmiş məhsul")).toBeTruthy();
  });
});
