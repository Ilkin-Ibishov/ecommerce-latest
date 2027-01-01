// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";

// #939 AC9: a failed purchases read shows an error inside the panel and nothing else. The read's own failure handling
// is the query library's; here the hook reports the failed state directly.
vi.mock("@/lib/hooks/useAdminQuery", () => ({
  useAdminQuery: () => ({ query: { data: undefined, isPending: false, isError: true } }),
}));
vi.mock("@/lib/store-context", () => ({ getStoreId: () => "store-1" }));
vi.mock("@/lib/i18n/context", async () => {
  const { getT } = await import("@/lib/i18n/messages");
  const value = { t: getT("en"), locale: "en" };
  return { useI18n: () => value };
});

import { PurchasesPanel } from "@/pages/admin/product-form/PurchasesPanel";

afterEach(cleanup);

describe("PurchasesPanel failed read (#939 AC9)", () => {
  it("says the purchases could not be loaded, with the panel title kept", () => {
    render(React.createElement(PurchasesPanel, { productId: "p-1" }));
    expect(screen.getByRole("alert").textContent).toBe("Purchases could not be loaded");
    expect(screen.getByRole("heading", { name: "Purchases" })).toBeTruthy();
  });
});
