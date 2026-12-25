// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  adminJson: vi.fn(),
  bannerSelectCount: 0,
  banners: [] as Array<{
    id: string;
    title: string;
    subtitle: string;
    image_url: string;
    cta_text: string;
    cta_url: string;
    sort_order: number;
    active: boolean;
  }>,
  products: [] as Array<{
    id: string;
    slug: string;
    product_translations: Array<{ lang_code: string; title: string }>;
  }>,
}));

vi.mock("@/lib/hooks/useAdminRole", async () => {
  const { adminRoleFor } = await import("./helpers/admin-role");
  return { useAdminRole: () => adminRoleFor("admin") };
});

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: (table: string) => {
      if (table === "banners") {
        return {
          select: () => ({
            order: () => ({
              order: async () => {
                mocks.bannerSelectCount += 1;
                return { data: mocks.banners, error: null };
              },
            }),
          }),
        };
      }
      if (table === "products") {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                order: async () => ({ data: mocks.products, error: null }),
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  }),
}));

vi.mock("@/lib/admin-fetch", () => ({
  adminFetch: vi.fn(),
  adminJson: mocks.adminJson,
}));

vi.mock("@/lib/i18n/context");

import BannersPage from "@/pages/admin/BannersPage";
import { extractProductSlug } from "@/pages/admin/banners/banner-helpers";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.bannerSelectCount = 0;
  mocks.banners = [
    { id: "b1", title: "Watch Hero", subtitle: "", image_url: "", cta_text: "Buy", cta_url: "/products/gold-watch", sort_order: 0, active: true },
    { id: "b2", title: "Gift Box", subtitle: "", image_url: "", cta_text: "View", cta_url: "/categories", sort_order: 1, active: false },
  ];
  mocks.products = [
    { id: "p1", slug: "gold-watch", product_translations: [{ lang_code: "az", title: "Qızılı saat" }] },
  ];
  mocks.adminJson.mockResolvedValue({ success: true });
});

afterEach(() => {
  cleanup();
});

describe("extractProductSlug", () => {
  it("extracts slug only from exact locale-less /products/<slug> paths", () => {
    expect(extractProductSlug("/products/gold-watch")).toBe("gold-watch");
    expect(extractProductSlug("/az/products/gold-watch")).toBeNull();
    expect(extractProductSlug("/products/gold-watch?ref=hero")).toBeNull();
    expect(extractProductSlug("/categories")).toBeNull();
    expect(extractProductSlug("https://example.com/products/x")).toBeNull();
  });
});

describe("BannersPage UI/UX improvements", () => {
  it("shows 1-based positions, status badges, resolved product titles, scoped labels, and swaps order on move", async () => {
    render(<BannersPage />);

    await screen.findByText("Watch Hero");
    expect(screen.getByText("#1")).toBeTruthy();
    expect(screen.getByText("#2")).toBeTruthy();
    expect(screen.getByText("Admin.Banners.statusActive")).toBeTruthy();
    expect(screen.getByText("Admin.Banners.statusHidden")).toBeTruthy();
    expect(screen.getByText("Admin.Banners.destinationProductPrefix Qızılı saat")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Admin.Banners.moveDown: Watch Hero" }));

    await waitFor(() => {
      expect(mocks.adminJson).toHaveBeenCalledTimes(2);
    });
    expect(mocks.adminJson).toHaveBeenCalledWith(
      expect.stringContaining("/admin/banners/b1"),
      expect.objectContaining({ method: "PATCH", body: expect.stringContaining('"sort_order":1') }),
    );
    expect(mocks.adminJson).toHaveBeenCalledWith(
      expect.stringContaining("/admin/banners/b2"),
      expect.objectContaining({ method: "PATCH", body: expect.stringContaining('"sort_order":0') }),
    );
  });

  it("resyncs banners from DB when reorder partially fails", async () => {
    mocks.adminJson
      .mockResolvedValueOnce({ success: true })
      .mockRejectedValueOnce(new Error("Reorder partial failure"));

    render(<BannersPage />);
    await screen.findByText("Watch Hero");
    const loadsBefore = mocks.bannerSelectCount;

    fireEvent.click(screen.getByRole("button", { name: "Admin.Banners.moveDown: Watch Hero" }));

    expect((await screen.findByRole("alert")).textContent).toContain("Reorder partial failure");
    expect(mocks.bannerSelectCount).toBeGreaterThan(loadsBefore);
  });

  it("defaults new banners to product picker, clears stale custom URL on switch back, and shows empty search message", async () => {
    mocks.products = Array.from({ length: 10 }, (_, idx) => ({
      id: `p${idx}`,
      slug: `item-${idx}`,
      product_translations: [{ lang_code: "en", title: `Product ${idx}` }],
    }));

    render(<BannersPage />);
    await screen.findByText("Watch Hero");

    fireEvent.click(screen.getByRole("button", { name: /Admin\.Banners\.addBanner/ }));
    const productSelect = (await screen.findByRole("combobox", { name: "Admin.Banners.selectProduct" })) as HTMLSelectElement;
    fireEvent.change(productSelect, { target: { value: "item-0" } });
    expect(productSelect.value).toBe("item-0");
    expect(screen.getByText("→ /en/products/item-0")).toBeTruthy();

    // Searching for a non-existent product while one is already selected must still show noProductsMatch
    const searchInput = screen.getByPlaceholderText("Admin.Banners.searchProducts");
    fireEvent.change(searchInput, { target: { value: "zzzz-missing" } });
    expect(screen.getByText("Admin.Banners.noProductsMatch")).toBeTruthy();

    // Switching to custom, typing a custom URL, and switching back to product clears the stale custom URL
    fireEvent.click(screen.getByRole("radio", { name: "Admin.Banners.destinationCustom" }));
    const urlInput = screen.getByPlaceholderText("Admin.Banners.placeholderCtaUrl") as HTMLInputElement;
    fireEvent.change(urlInput, { target: { value: "/sale" } });
    expect(urlInput.value).toBe("/sale");

    fireEvent.click(screen.getByRole("radio", { name: "Admin.Banners.destinationProduct" }));
    const resetSelect = screen.getByRole("combobox", { name: "Admin.Banners.selectProduct" }) as HTMLSelectElement;
    expect(resetSelect.value).toBe("");
    expect(screen.queryByText("→ /en/sale")).toBeNull();
  });
});
