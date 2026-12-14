// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ apiJson: vi.fn(), apiFetch: vi.fn(), navigate: vi.fn(), search: "" }));

vi.mock("@/lib/api-client", () => ({ apiJson: mocks.apiJson, apiFetch: mocks.apiFetch }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "az" }) }));
vi.mock("@/lib/settings/context", () => ({ useSettings: () => ({ getStoreName: () => "Shop" }) }));
vi.mock("@/lib/useDocumentHead", () => ({ useDocumentHead: () => undefined }));
vi.mock("@/lib/queries/categories", () => ({ getCategoriesTree: async () => [] }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/components/storefront/ProductGrid", () => ({
  ProductGrid: ({ products }: { products: Array<{ id: string; title: string }> }) =>
    React.createElement("ul", null, products.map((p) => React.createElement("li", { key: p.id }, p.title))),
}));
vi.mock("@/components/storefront/ProductSkeleton", () => ({ ProductSkeletonGrid: () => null }));
vi.mock("@/components/storefront/StorefrontBreadcrumb", () => ({ StorefrontBreadcrumb: () => null, resolveBreadcrumbPath: () => [] }));
vi.mock("wouter", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => React.createElement("a", { href, ...rest }, children),
  useSearch: () => mocks.search,
  useLocation: () => ["/", mocks.navigate],
}));

import { buildMenu, type PublicCategory } from "@/lib/queries/public-categories";
import { ReviewForm } from "@/components/storefront/product-detail/ReviewForm";
import CategoryPage from "@/pages/storefront/CategoryPage";

const cat = (id: string, parent: string | null, count: number, position = 0): PublicCategory => ({
  id, slug: id, icon_url: null, parent_id: parent, position, product_count: count,
  category_translations: [{ lang_code: "az", title: id.toUpperCase() }],
});
const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });

beforeEach(() => { vi.clearAllMocks(); mocks.search = ""; });
afterEach(() => cleanup());

describe("S12d menu", () => {
  it("keeps the API order and leaves out categories without visible products", () => {
    const menu = buildMenu([cat("geyim", null, 5), cat("koynek", "geyim", 5), cat("sapka", "geyim", 0), cat("bos", null, 0), cat("qida", null, 2)]);
    expect(menu.map((m) => m.slug)).toEqual(["geyim", "qida"]);
    expect(menu[0].subcategories.map((s) => s.slug)).toEqual(["koynek"]);
  });
});

describe("S12d category page", () => {
  const page = (category: PublicCategory, subs: PublicCategory[]) =>
    json({ category, subcategories: subs, products: [{ id: "p1", product_translations: [{ lang_code: "az", title: "Lamp" }] }], total: 1 });

  it("shows Hamısı and each subcategory with products, with counts, and passes the chosen sub to the API", async () => {
    mocks.search = "sub=koynek";
    mocks.apiFetch.mockResolvedValue(page(cat("geyim", null, 7), [cat("koynek", "geyim", 4), cat("sapka", "geyim", 0)]));
    render(React.createElement(CategoryPage, { locale: "az", slug: "geyim" }));
    const all = await screen.findByRole("link", { name: /CategoryPage.allChip/ });
    // Design D: the count is a quiet number after the label, no brackets.
    expect(all.querySelector("span")?.textContent).toBe("7");
    const sub = screen.getByRole("link", { name: /KOYNEK/ });
    expect(sub.getAttribute("aria-current")).toBe("page");
    expect(sub.querySelector("span")?.textContent).toBe("4");
    expect(screen.queryByRole("link", { name: /SAPKA/ })).toBeNull();
    expect(mocks.apiFetch.mock.calls[0][0]).toContain("&sub=koynek");
  });

  it("an unknown subcategory link opens the whole category instead of not found", async () => {
    mocks.search = "sub=old&sort=newest&page=2";
    mocks.apiFetch.mockResolvedValue(json({ error: "Subcategory not found" }, 404));
    render(React.createElement(CategoryPage, { locale: "az", slug: "geyim" }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/az/categories/geyim?sort=newest", { replace: true }));
    expect(screen.queryByText("CategoryPage.notFound")).toBeNull();
  });

  it("moves an old link to the category's live link", async () => {
    mocks.apiFetch.mockResolvedValue(page(cat("geyim-yeni", null, 1), []));
    render(React.createElement(CategoryPage, { locale: "az", slug: "geyim" }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/az/categories/geyim-yeni", { replace: true }));
  });
});

describe("S12d review form", () => {
  it("a 403 that is not the eligibility answer shows the plain error, not the delivery message", async () => {
    mocks.apiJson.mockResolvedValue({ status: "ok" });
    mocks.apiFetch.mockResolvedValue({ ok: false, status: 403, json: async () => ({ error: "forbidden" }) });
    render(React.createElement(ReviewForm, { productId: "p1", userId: "u1", onSignIn: vi.fn() }));
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Text" } });
    fireEvent.click(screen.getByRole("button", { name: /ProductDetail.submitReview/ }));
    await screen.findByText("ProductDetail.reviewError");
    expect(screen.queryByText("ProductDetail.reviewNeedsDelivery")).toBeNull();
  });


  it("a guest is asked to sign in and no eligibility check runs", () => {
    const onSignIn = vi.fn();
    render(React.createElement(ReviewForm, { productId: "p1", userId: null, onSignIn }));
    fireEvent.click(screen.getByRole("button", { name: "ProductDetail.signInToReview" }));
    expect(onSignIn).toHaveBeenCalled();
    expect(mocks.apiJson).not.toHaveBeenCalled();
  });

  it("a customer without a delivered order is told why and gets no form", async () => {
    mocks.apiJson.mockResolvedValue({ status: "no_delivered_order" });
    render(React.createElement(ReviewForm, { productId: "p1", userId: "u1", onSignIn: vi.fn() }));
    await screen.findByText("ProductDetail.reviewNeedsDelivery");
    expect(mocks.apiJson).toHaveBeenCalledWith("/products/p1/comments/eligibility", { auth: "user" });
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("an eligible customer sends a review and sees it is waiting for approval", async () => {
    mocks.apiJson.mockResolvedValue({ status: "ok" });
    mocks.apiFetch.mockResolvedValue(json({}, 201));
    render(React.createElement(ReviewForm, { productId: "p1", userId: "u1", onSignIn: vi.fn() }));
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Yaxşıdır" } });
    fireEvent.click(screen.getByRole("button", { name: /ProductDetail.submitReview/ }));
    expect((await screen.findByRole("status")).textContent).toBe("ProductDetail.reviewSuccess");
    expect(JSON.parse(mocks.apiFetch.mock.calls[0][1].body)).toEqual({ content: "Yaxşıdır" });
  });

  it("an already reviewed answer from the server replaces the form", async () => {
    mocks.apiJson.mockResolvedValue({ status: "ok" });
    mocks.apiFetch.mockResolvedValue(json({ error: "review_exists" }, 409));
    render(React.createElement(ReviewForm, { productId: "p1", userId: "u1", onSignIn: vi.fn() }));
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Again" } });
    fireEvent.click(screen.getByRole("button", { name: /ProductDetail.submitReview/ }));
    await screen.findByText("ProductDetail.reviewAlreadyDone");
  });
});
