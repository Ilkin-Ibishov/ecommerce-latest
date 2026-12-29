// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  selectHomeShelf: vi.fn().mockResolvedValue({ data: [{ id: "p1", stock: 9 }] }),
  selectDealOfTheDay: vi.fn().mockResolvedValue({ data: null }),
  fetchListingSummary: vi.fn().mockResolvedValue(new Map([["p1", { available: 4, variantCount: 2, fromPrice: 5 }]])),
}));

vi.mock("@/lib/queries/storefront-reads", () => mocks);
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/queries/public-categories", () => ({
  fetchPublicCategories: vi.fn().mockResolvedValue([]),
  buildMenu: () => [],
}));

import { useHomeData } from "@/components/storefront/home/useHomeData";

describe("useHomeData", () => {
  it("shows the cached shelves at once on the next visit, without reading again", async () => {
    const client = new QueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client }, children);

    const first = renderHook(() => useHomeData(true), { wrapper });
    await waitFor(() => expect(first.result.current.featured[0]?.stock).toBe(4));
    first.unmount();

    const again = renderHook(() => useHomeData(true), { wrapper });
    expect(again.result.current.loading).toBe(false);
    expect(again.result.current.featured[0]?.fromPrice).toBe(5);
    expect(mocks.selectHomeShelf).toHaveBeenCalledTimes(2);
    expect(mocks.fetchListingSummary).toHaveBeenCalledTimes(1);
  });
});
