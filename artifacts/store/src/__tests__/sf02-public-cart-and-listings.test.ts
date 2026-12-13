// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { withStoreEq } from "./helpers/store-scope-mock";
import React from "react";
import { render, act, waitFor, screen, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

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
import productsPublicRouter from "../../../api-server/src/routes/products";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
}));

vi.mock("../../../api-server/src/lib/supabase", () => ({
  getAdminSupabase: () => mocks.mockAdmin,
}));
vi.mock("../../../api-server/src/middlewares/platformStatus", () => ({
  platformStatus: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

function TestHarness() {
  const { items, addItem } = useCart();
  return React.createElement("div", null, [
    React.createElement("span", { key: "count", "data-testid": "cart-count" }, String(items.length)),
    React.createElement("button", {
      key: "add-zero",
      onClick: () => addItem({ product_id: "p0", slug: "zero", title: "Zero", price: 0, image: null }, 1),
    }, "add-zero"),
    React.createElement("button", {
      key: "add-neg",
      onClick: () => addItem({ product_id: "pn", slug: "neg", title: "Neg", price: -5, image: null }, 1),
    }, "add-neg"),
    React.createElement("button", {
      key: "add-ok",
      onClick: () => addItem({ product_id: "p1", slug: "ok", title: "OK", price: 12.5, image: null }, 1),
    }, "add-ok"),
  ]);
}

beforeEach(() => {
  localStorage.clear();
  toastCalls.length = 0;
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("SF-02: Public cart validation, reload notice, and price<=0 filtering", () => {
  it("addItem rejects price <= 0 and accepts price > 0, matching reload validation", () => {
    render(React.createElement(CartProvider, null, React.createElement(TestHarness)));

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
      React.createElement(
        CartProvider,
        null,
        React.createElement(
          I18nProvider,
          { locale: "en" },
          React.createElement(CartLoadNotice),
          React.createElement(TestHarness),
        ),
      ),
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
      React.createElement(
        QueryClientProvider,
        { client: qc },
        React.createElement(
          CartProvider,
          null,
          React.createElement(ProductCard, {
            productId: "p-free",
            slug: "free-item",
            title: "Free Item",
            price: 0,
            image: null,
            stock: 10,
            locale: "en",
          }),
        ),
      ),
    );
    expect(screen.queryByRole("button", { name: "ProductCard.addToCart" })).toBeNull();
  });

  it("POST /api/products/prices omits products with price <= 0", async () => {
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "products") {
          return {
            select: () => withStoreEq({
              in: async () => ({
                data: [
                  { id: "00000000-0000-4000-8000-000000000001", price: 0, stock: 5, slug: "z", product_variants: [{ id: "v0", price: 0, is_default: true }] },
                  { id: "00000000-0000-4000-8000-000000000002", price: 19.99, stock: 5, slug: "ok", product_variants: [{ id: "v1", price: 19.99, is_default: true }] },
                ],
              }),
            }),
          };
        }
        return { select: () => withStoreEq({ in: async () => ({ data: [] }) }) };
      },
    };

    const stack = (productsPublicRouter as unknown as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: () => void) => unknown }> } }> }).stack;
    const layer = stack.find((l) => l.route?.path === "/products/prices" && l.route.methods.post)!;
    let status = 200;
    let body: Record<string, unknown> = {};
    const req = { method: "POST", body: { product_ids: ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"] }, params: {}, query: {}, headers: {} };
    const res = { status(c: number) { status = c; return this; }, json(b: Record<string, unknown>) { body = b; return this; } };
    for (const h of layer.route!.stack) {
      await h.handle(req, res, () => {});
    }
    expect(status).toBe(200);
    expect(body).not.toHaveProperty("00000000-0000-4000-8000-000000000001");
    expect(body).toHaveProperty("00000000-0000-4000-8000-000000000002");
  });
});
