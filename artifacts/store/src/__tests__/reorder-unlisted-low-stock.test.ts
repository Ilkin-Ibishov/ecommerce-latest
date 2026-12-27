// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, cleanup, waitFor, screen, within } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { I18nProvider } from "@/lib/i18n/context";
import { ModuleChromeContext } from "@/components/admin/module-chrome-context";

const mocks = vi.hoisted(() => ({
  adminJson: vi.fn(),
}));

vi.mock("@/lib/admin-fetch", () => ({ adminJson: mocks.adminJson }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/hooks/useAdminRole", () => ({
  useAdminRole: () => ({ can: () => true, loading: false }),
}));

import ReorderPage from "@/pages/admin/ReorderPage";

function renderReorder(actionsSlot: HTMLElement | null = null) {
  const { hook } = memoryLocation({ path: "/admin/inventory/reorder", static: true });
  return render(
    React.createElement(
      I18nProvider,
      {
        locale: "en",
        includeAdmin: true,
        children: React.createElement(
          Router,
          {
            hook,
            children: React.createElement(
              ModuleChromeContext.Provider,
              { value: { ownsTitle: Boolean(actionsSlot), actionsSlot, subtitleSlot: null } },
              React.createElement(ReorderPage),
            ),
          },
        ),
      },
    ),
  );
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("ReorderPage (#753)", () => {
  it("explains unlisted zero-sales low-stock items when suggestions are empty", async () => {
    mocks.adminJson
      .mockResolvedValueOnce({ suggestions: [], count: 0 })
      .mockResolvedValueOnce({ variants: [{ variant_id: "v-1" }, { variant_id: "v-2" }], count: 2 });

    renderReorder();
    await waitFor(() => {
      expect(screen.getByText("Nothing needs reordering right now.")).toBeTruthy();
    });
    expect(
      screen.getByText("2 out-of-stock or low-stock item(s) had no sales in the last 28 days and are not listed here."),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "View low stock" }).getAttribute("href")).toBe("/admin/inventory?filter=low_stock");
  });

  it("hides the unlisted notice when every low-stock variant is already listed", async () => {
    mocks.adminJson
      .mockResolvedValueOnce({
        suggestions: [
          {
            variant_id: "v-1",
            product_id: "p-1",
            product_title: "Gift Box",
            variant_sku: "GB-1",
            barcode: null,
            unit_of_measure: "pcs",
            supplier_id: null,
            supplier_name: null,
            supplier_contact: null,
            on_hand: 2,
            reserved_quantity: 0,
            available_quantity: 2,
            units_sold_window: 10,
            sales_count: 5,
            velocity: 0.36,
            days_of_cover: 5.6,
            suggested_qty: 20,
            has_enough_data: true,
          },
        ],
        count: 1,
      })
      .mockResolvedValueOnce({ variants: [{ variant_id: "v-1" }], count: 1 });

    renderReorder();
    await waitFor(() => expect(screen.getByText("Gift Box")).toBeTruthy());
    expect(screen.queryByRole("link", { name: "View low stock" })).toBeNull();
  });

  it("keeps the search input out of the module header actions slot", async () => {
    const slot = document.createElement("div");
    document.body.appendChild(slot);
    mocks.adminJson
      .mockResolvedValueOnce({
        suggestions: [
          {
            variant_id: "v-1",
            product_id: "p-1",
            product_title: "Gift Box",
            variant_sku: "GB-1",
            barcode: null,
            unit_of_measure: "pcs",
            supplier_id: null,
            supplier_name: null,
            supplier_contact: null,
            on_hand: 2,
            reserved_quantity: 0,
            available_quantity: 2,
            units_sold_window: 10,
            sales_count: 5,
            velocity: 0.36,
            days_of_cover: 5.6,
            suggested_qty: 20,
            has_enough_data: true,
          },
        ],
        count: 1,
      })
      .mockResolvedValueOnce({ variants: [], count: 0 });

    renderReorder(slot);
    await waitFor(() => expect(screen.getByText("Gift Box")).toBeTruthy());
    expect(within(slot).queryByRole("searchbox")).toBeNull();
    expect(screen.getByRole("searchbox")).toBeTruthy();
    slot.remove();
  });
});
