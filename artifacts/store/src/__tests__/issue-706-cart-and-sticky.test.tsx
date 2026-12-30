// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { useRef } from "react";
import { render, screen, cleanup, fireEvent, renderHook, act } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { I18nProvider } from "@/lib/i18n/context";
import { CartProvider, useCart } from "@/lib/cart/context";
import { isValidCartItem } from "@/lib/cart/validation";
import { StickyAddToCartBar } from "@/components/storefront/StickyAddToCartBar";
import { CartLine } from "@/components/storefront/cart/CartLine";
import CartDrawer from "@/components/storefront/CartDrawer";
import { CheckoutSummary } from "@/components/storefront/checkout/CheckoutSummary";

const toastCartAddMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/posthog", () => ({ captureEvent: vi.fn() }));
vi.mock("@/hooks/use-toast", () => ({ toastCartAdd: toastCartAddMock, toast: vi.fn() }));
vi.mock("@/lib/settings/context", () => ({
  useSettings: () => ({ settings: { delivery_fee_azn: null, free_delivery_threshold_azn: null } }),
}));

beforeEach(() => {
  localStorage.clear();
  toastCartAddMock.mockReset();
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
  globalThis.IntersectionObserver = class {
    constructor(private cb: IntersectionObserverCallback) {}
    observe() { this.cb([{ isIntersecting: false } as IntersectionObserverEntry], this as unknown as IntersectionObserver); }
    disconnect() {}
    unobserve() {}
    takeRecords() { return []; }
    root = null;
    rootMargin = "";
    thresholds = [];
  } as unknown as typeof IntersectionObserver;
});

afterEach(() => cleanup());

function wrap(locale: "az" | "ru" | "en", ui: React.ReactNode) {
  const { hook } = memoryLocation({ path: `/${locale}/products/demo` });
  return render(
    <WouterRouter hook={hook}>
      <I18nProvider locale={locale}>
        <CartProvider>{ui}</CartProvider>
      </I18nProvider>
    </WouterRouter>,
  );
}

describe("gh-706: StickyAddToCartBar stays in cart", () => {
  function Harness({ variantId }: { variantId?: string }) {
    const ref = useRef<HTMLDivElement>(null);
    const { addItem, getItemQty } = useCart();
    return (
      <>
        <div ref={ref} />
        <button
          type="button"
          onClick={() =>
            addItem({ product_id: "other-p", slug: "other", title: "Other", price: 10, image: null }, 1)
          }
        >
          add-other
        </button>
        <span data-testid="main-qty">{getItemQty(variantId ? `main-p:${variantId}` : "main-p")}</span>
        <StickyAddToCartBar
          primaryCtaRef={ref}
          product={{
            product_id: "main-p",
            variant_id: variantId ?? null,
            slug: "main",
            title: "Main",
            price: 20,
            original_price: 30,
            image: null,
            stock: 5,
          }}
        />
      </>
    );
  }

  it("switches to disabled 'In your cart' after adding main product and stays so after adding a recommendation", () => {
    wrap("en", <Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Add to Cart" }));
    expect(screen.getByTestId("main-qty").textContent).toBe("1");
    expect(toastCartAddMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "add-other" }));

    const inCartBtn = screen.getByRole("button", { name: "In your cart" }) as HTMLButtonElement;
    expect(inCartBtn.disabled).toBe(true);
    fireEvent.click(inCartBtn);
    expect(screen.getByTestId("main-qty").textContent).toBe("1");
    expect(toastCartAddMock).toHaveBeenCalledTimes(1);
  });

  it("shows quantity suffix when more than 1 unit is already in cart", () => {
    localStorage.setItem(
      "cart_items",
      JSON.stringify([{ product_id: "main-p", slug: "main", title: "Main", price: 20, quantity: 2, image: null }]),
    );
    wrap("en", <Harness />);
    expect((screen.getByRole("button", { name: "In your cart (2)" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("stores original_price when adding a discounted product from sticky bar", () => {
    wrap("en", <Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Add to Cart" }));
    const stored = JSON.parse(localStorage.getItem("cart_items") ?? "[]");
    expect(stored[0].original_price).toBe(30);
    expect(stored[0].price).toBe(20);
  });

  it("resets to 'Add to Cart' when switching to a variant not in cart", () => {
    const view = wrap("en", <Harness variantId="v1" />);
    fireEvent.click(screen.getByRole("button", { name: "Add to Cart" }));
    expect(screen.getByRole("button", { name: "In your cart" })).toBeTruthy();

    const { hook } = memoryLocation({ path: "/en/products/demo" });
    view.rerender(
      <WouterRouter hook={hook}>
        <I18nProvider locale="en">
          <CartProvider>
            <Harness variantId="v2" />
          </CartProvider>
        </I18nProvider>
      </WouterRouter>,
    );
    expect(screen.getByRole("button", { name: "Add to Cart" })).toBeTruthy();
  });
});

describe("gh-706: Discounted compare-at price and savings in cart", () => {
  it("validates optional original_price and clears stale compare-at price on non-sale update", () => {
    expect(isValidCartItem({ product_id: "p1", slug: "s", title: "T", price: 20, image: null, quantity: 1 })).toBe(true);
    expect(isValidCartItem({ product_id: "p1", slug: "s", title: "T", price: 20, original_price: 30, image: null, quantity: 1 })).toBe(true);
    expect(isValidCartItem({ product_id: "p1", slug: "s", title: "T", price: 20, original_price: -5, image: null, quantity: 1 })).toBe(false);

    const wrapper = ({ children }: { children: React.ReactNode }) => <CartProvider>{children}</CartProvider>;
    const { result } = renderHook(() => useCart(), { wrapper });
    act(() => { result.current.addItem({ product_id: "p1", slug: "bag", title: "Bag", price: 20, original_price: 30, image: null }, 1); });
    expect(result.current.items[0].original_price).toBe(30);
    expect(result.current.subtotal).toBe(20);
    act(() => { result.current.setPrice("p1", 30); });
    expect(result.current.items[0].original_price).toBeUndefined();
    act(() => { result.current.addItem({ product_id: "p1", slug: "bag", title: "Bag", price: 25, original_price: 40, image: null }, 1); });
    expect(result.current.items[0].original_price).toBe(40);
    act(() => { result.current.addItem({ product_id: "p1", slug: "bag", title: "Bag", price: 40, image: null }, 1); });
    expect(result.current.items[0].original_price).toBeUndefined();
  });

  it("keeps original_price on an unchanged price refresh and clears it on a changed one", () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => <CartProvider>{children}</CartProvider>;
    const { result } = renderHook(() => useCart(), { wrapper });
    act(() => { result.current.addItem({ product_id: "p1", slug: "bag", title: "Bag", price: 20, original_price: 30, image: null }, 1); });
    act(() => { result.current.setPrice("p1", 20); });
    expect(result.current.items[0].original_price).toBe(30);
    act(() => { result.current.setPrice("p1", 25); });
    expect(result.current.items[0].price).toBe(25);
    expect(result.current.items[0].original_price).toBeUndefined();
  });

  it("shows strikethrough old unit price and line total in CartLine when discounted", () => {
    wrap(
      "en",
      <ul>
        <CartLine
          item={{ product_id: "p1", slug: "bag", title: "Bag", price: 20, original_price: 30, quantity: 2, image: null }}
          locale="en"
          index={0}
          onNavigate={vi.fn()}
          onQty={vi.fn()}
          onRemove={vi.fn()}
        />
      </ul>,
    );
    expect(screen.getByText("30.00 AZN").className).toContain("line-through");
    expect(screen.getByText("60.00 AZN").className).toContain("line-through");
    expect(screen.getByText("40.00 AZN")).toBeTruthy();
  });

  it("shows savings row in CartDrawer footer and strikethrough line total in CheckoutSummary", () => {
    localStorage.setItem(
      "cart_items",
      JSON.stringify([
        { product_id: "p1", slug: "bag", title: "Bag", price: 20, original_price: 30, quantity: 2, image: null },
        { product_id: "p2", slug: "hat", title: "Hat", price: 15, quantity: 1, image: null },
      ]),
    );
    wrap("en", <CartDrawer open onClose={vi.fn()} locale="en" />);
    const savings = screen.getByText("Savings");
    expect(savings.parentElement?.textContent).toBe("Savings20.00 AZN");
    expect(screen.getByText("Total").compareDocumentPosition(savings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("55.00 AZN")).toBeTruthy();
    cleanup();

    wrap(
      "en",
      <CheckoutSummary
        items={[{ product_id: "p1", slug: "bag", title: "Bag", price: 20, original_price: 30, quantity: 2, image: null }]}
        onRemove={vi.fn()}
        subtotal={40}
        discount={null}
        deliveryValue={<span>Free</span>}
        totalLabel="Total"
        totalAmount={40}
        coupon={null}
        submit={<button type="submit">Pay</button>}
      />,
    );
    expect(screen.getByText("60.00 AZN").className).toContain("line-through");
  });
});
