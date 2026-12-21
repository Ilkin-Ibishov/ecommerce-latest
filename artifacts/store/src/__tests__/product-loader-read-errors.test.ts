// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { isNoRowError, readErrorText } from "@/lib/supabase/read-error";

// Tenant isolation test 2026-12-19, D1: another store's product id showed PostgREST's raw
// "Cannot coerce the result to a single JSON object" on the product edit page.
const mocks = vi.hoisted(() => ({
  productRes: { data: null, error: null } as { data: unknown; error: unknown },
  report: vi.fn(),
}));

vi.mock("@/lib/sentry", () => ({ reportReactError: mocks.report }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/queries/admin-reads", () => ({
  selectCategoryOptions: async () => ({ data: [] }),
  selectProductForEdit: async () => mocks.productRes,
  selectProductSpecs: async () => ({ data: [] }),
}));

import { useProductLoader, type ProductLoaderSetters } from "@/pages/admin/product-form/useProductLoader";

const NO_ROW = { code: "PGRST116", message: "Cannot coerce the result to a single JSON object" };

function setters(): ProductLoaderSetters {
  const fn = () => vi.fn();
  return {
    setAllCategories: fn(), setLoadError: fn(), setNotFound: fn(), setLoadingProduct: fn(), setSku: fn(),
    setBarcode: fn(), setBarcodeSource: fn(), setInitialBarcode: fn(), setSlug: fn(), setPriceInput: fn(),
    setOriginalPriceInput: fn(), setBrand: fn(), setStock: fn(), setSortOrder: fn(), setIsFeatured: fn(),
    setIsOnSale: fn(), setIsDeal: fn(), setTranslations: fn(), setImages: fn(), setCategoryIds: fn(), setSpecs: fn(),
    setInitialSnapshot: fn(),
  } as unknown as ProductLoaderSetters;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("read errors from browser Supabase reads", () => {
  it("treats PGRST116 as no row and nothing else", () => {
    expect(isNoRowError(NO_ROW)).toBe(true);
    expect(isNoRowError({ code: "42501", message: "denied" })).toBe(false);
    expect(isNoRowError(null)).toBe(false);
  });

  it("returns the fallback, never the database text, and reports the error", () => {
    expect(readErrorText({ code: "XX000", message: "relation products does not exist" }, "Xəta baş verdi")).toBe("Xəta baş verdi");
    expect(mocks.report).toHaveBeenCalledTimes(1);
    expect(String(mocks.report.mock.calls[0][0])).toContain("XX000");
  });

  it("shows not found for a product id that is not in this store", async () => {
    mocks.productRes = { data: null, error: NO_ROW };
    const s = setters();
    renderHook(() => useProductLoader("other-store-product", 0, s));
    await waitFor(() => expect(s.setNotFound).toHaveBeenCalledWith(true));
    expect(s.setLoadError).not.toHaveBeenCalled();
    expect(s.setLoadingProduct).toHaveBeenCalledWith(false);
  });

  it("keeps the database text off the page on any other read error", async () => {
    mocks.productRes = { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };
    const s = setters();
    renderHook(() => useProductLoader("p-1", 0, s));
    await waitFor(() => expect(s.setLoadError).toHaveBeenCalled());
    const shown = (s.setLoadError as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(String(shown)).not.toContain("statement timeout");
    expect(s.setNotFound).not.toHaveBeenCalled();
  });
});
