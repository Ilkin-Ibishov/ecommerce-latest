// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, waitFor, screen, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const toastCalls: Array<{ description?: unknown; variant?: unknown }> = [];
vi.mock("@/hooks/use-toast", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/use-toast")>();
  return {
    ...actual,
    toast: (opts: { description?: unknown; variant?: unknown }) => {
      toastCalls.push(opts);
      return { id: "1", dismiss: vi.fn(), update: vi.fn() };
    },
    toastCartAdd: vi.fn(),
  };
});

import { CartProvider, useCart } from "@/lib/cart/context";
import { I18nProvider } from "@/lib/i18n/context";
import { getT } from "@/lib/i18n/messages";
import { CartLoadNotice } from "@/components/storefront/CartLoadNotice";
import ProductCard from "@/components/storefront/ProductCard";

function TestHarness() {
  const { items, addItem } = useCart();
  return (
    <div>
      <span data-testid="cart-count">{String(items.length)}</span>
      <button onClick={() => addItem({ product_id: "p0", slug: "zero", title: "Zero", price: 0, image: null }, 1)}>add-zero</button>
      <button onClick={() => addItem({ product_id: "pn", slug: "neg", title: "Neg", price: -5, image: null }, 1)}>add-neg</button>
      <button onClick={() => addItem({ product_id: "p1", slug: "ok", title: "OK", price: 12.5, image: null }, 1)}>add-ok</button>
    </div>
  );
}

beforeEach(() => {
  localStorage.clear();
  toastCalls.length = 0;
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("SF-02: Public cart validation, reload notice, and price<=0 filtering", () => {
  it("addItem rejects price <= 0 and accepts price > 0, matching reload validation", () => {
    render(<CartProvider><TestHarness /></CartProvider>);

    act(() => { screen.getByText("add-zero").click(); });
    expect(screen.getByTestId("cart-count").textContent).toBe("0");

    act(() => { screen.getByText("add-neg").click(); });
    expect(screen.getByTestId("cart-count").textContent).toBe("0");

    act(() => { screen.getByText("add-ok").click(); });
    expect(screen.getByTestId("cart-count").textContent).toBe("1");
  });

  it("removes invalid-price item from localStorage on reload and shows localized toast", async () => {
    localStorage.setItem("cart_items", JSON.stringify([
      { product_id: "bad", slug: "bad", title: "Bad", price: 0, image: null, quantity: 1 },
      { product_id: "good", slug: "good", title: "Good", price: 15, image: null, quantity: 2 },
    ]));

    render(
      <CartProvider>
        <I18nProvider locale="en">
          <CartLoadNotice />
          <TestHarness />
        </I18nProvider>
      </CartProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("cart-count").textContent).toBe("1");
    });
    expect(toastCalls).toHaveLength(1);
    expect(toastCalls[0].description).toBe(getT("en")("Toast.cartItemsRemoved"));
    expect(toastCalls[0].variant).toBe("destructive");
  });

  it("ProductCard hides quick-add button when price <= 0", () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CartProvider>
          <ProductCard productId="p-free" slug="free-item" title="Free Item" price={0} image={null} stock={10} locale="en" />
        </CartProvider>
      </QueryClientProvider>,
    );
    expect(screen.queryByRole("button", { name: "ProductCard.addToCart" })).toBeNull();
  });

  it("ProductCard quick-add with several variants navigates to the product page and does not add to cart", () => {
    toastCalls.length = 0;
    const loc = memoryLocation({ path: "/en", record: true });
    const qc = new QueryClient();
    render(
      <Router hook={loc.hook} searchHook={loc.searchHook}>
        <QueryClientProvider client={qc}>
          <CartProvider>
            <ProductCard productId="p-multi" slug="multi-item" title="Multi" price={20} image={null} stock={5} locale="en" variantCount={3} />
          </CartProvider>
        </QueryClientProvider>
      </Router>,
    );
    act(() => {
      screen.getAllByRole("button")[0].click(); // first button in the card is quick-add
    });
    expect(loc.history).toContain("/en/products/multi-item");
    expect(toastCalls.length).toBe(0);
  });
});
