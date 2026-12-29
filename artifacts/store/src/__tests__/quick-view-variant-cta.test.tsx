// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  setLocation: vi.fn(),
  addItem: vi.fn(() => true),
  fetchQuickViewProduct: vi.fn(),
}));

vi.mock("wouter", () => ({
  useLocation: () => ["/", mocks.setLocation],
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href, ...rest }, children),
}));
vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k, locale: "az" }),
}));
vi.mock("@/lib/settings/context", () => ({
  useOptionalSettings: () => null,
}));
vi.mock("@/lib/cart/context", () => ({
  useCart: () => ({ addItem: mocks.addItem }),
}));
vi.mock("@/hooks/use-toast", () => ({
  toastCartAdd: vi.fn(),
}));
vi.mock("@/lib/queries/quick-view", () => ({
  fetchQuickViewProduct: mocks.fetchQuickViewProduct,
}));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? React.createElement("div", { role: "dialog" }, children) : null,
  DialogContent: ({ children }: { children: React.ReactNode }) =>
    React.createElement("div", null, children),
  DialogHeader: ({ children }: { children: React.ReactNode }) =>
    React.createElement("div", null, children),
  DialogTitle: ({ children }: { children: React.ReactNode }) =>
    React.createElement("h2", null, children),
}));

import { QuickViewModal } from "@/components/storefront/QuickViewModal";

const sampleProduct = {
  product_id: "p-teddy",
  slug: "teddy-bear",
  title: "Teddy Bear",
  price: 25,
  original_price: null,
  image: null,
  stock: 5,
};

function renderModal(props?: Partial<React.ComponentProps<typeof QuickViewModal>>) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const onClose = props?.onClose ?? vi.fn();
  const triggerRef = { current: null };
  render(
    <QueryClientProvider client={queryClient}>
      <QuickViewModal
        productSlug="teddy-bear"
        open
        onClose={onClose}
        triggerRef={triggerRef}
        locale="az"
        {...props}
      />
    </QueryClientProvider>,
  );
  return { onClose };
}

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("QuickViewModal variant CTA (#800)", () => {
  it("shows chooseOptions and navigates to PDP for multi-variant products", async () => {
    mocks.fetchQuickViewProduct.mockResolvedValue(sampleProduct);
    const onClose = vi.fn();
    renderModal({ variantCount: 3, onClose });

    const cta = await screen.findByRole("button", { name: "ProductCard.chooseOptions" });
    expect(cta).toBeTruthy();
    expect(screen.queryByRole("button", { name: "StickyBar.addToCart" })).toBeNull();

    fireEvent.click(cta);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mocks.setLocation).toHaveBeenCalledWith("/az/products/teddy-bear");
    expect(mocks.addItem).not.toHaveBeenCalled();
  });

  it("shows addToCart and adds to cart for single-variant products", async () => {
    mocks.fetchQuickViewProduct.mockResolvedValue(sampleProduct);
    renderModal({ variantCount: 1 });

    const cta = await screen.findByRole("button", { name: "StickyBar.addToCart" });
    expect(cta).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ProductCard.chooseOptions" })).toBeNull();

    fireEvent.click(cta);
    expect(mocks.addItem).toHaveBeenCalledTimes(1);
    expect(mocks.setLocation).not.toHaveBeenCalled();
  });

  it("shows outOfStock and disables the button when sold out, even for multi-variant products", async () => {
    mocks.fetchQuickViewProduct.mockResolvedValue({ ...sampleProduct, stock: 0 });
    renderModal({ variantCount: 3 });

    const cta = await screen.findByRole("button", { name: "StickyBar.outOfStock" });
    expect((cta as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "ProductCard.chooseOptions" })).toBeNull();
  });
});
