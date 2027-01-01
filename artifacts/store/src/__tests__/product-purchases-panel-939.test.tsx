// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import type { ProductPurchaseReceipt, ProductPurchasesResponse } from "@workspace/api-client-react";

// #939: the product page's "Alış" panel. What the server leaves out for a caller without money.view is tested in
// api-server tests/unit/product-purchases.test.ts; here: what the panel shows for each answer.
const mocks = vi.hoisted(() => ({ adminJson: vi.fn() }));

vi.mock("@/lib/admin-fetch", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin-fetch")>("@/lib/admin-fetch");
  return { ...actual, adminJson: mocks.adminJson };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/store-context", () => ({ getStoreId: () => "store-1" }));
vi.mock("@/lib/i18n/context", async () => {
  const { getT } = await import("@/lib/i18n/messages");
  const value = { t: getT("en"), locale: "en" };
  return { useI18n: () => value };
});

import { PurchasesPanel, landedDiffers } from "@/pages/admin/product-form/PurchasesPanel";

function receipt(n: number, overrides: Partial<ProductPurchaseReceipt> = {}): ProductPurchaseReceipt {
  return {
    receipt_id: `r-${n}`,
    receipt_number: `GR-2026-000${n}`,
    reference_note: null,
    received_at: `2026-12-${10 + n}T10:00:00Z`,
    supplier_id: "s-1",
    supplier_name: "Baku Gift",
    lines: [{ variant_id: "v-1", sku: "MUG-1", unit_of_measure: "pcs", options: [], quantity: 10 }],
    ...overrides,
  };
}

function renderPanel(answer: ProductPurchasesResponse) {
  mocks.adminJson.mockResolvedValue(answer);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { hook } = memoryLocation({ path: "/admin/products/p-1/edit" });
  return render(
    React.createElement(QueryClientProvider, { client },
      React.createElement(WouterRouter, { hook, children: React.createElement(PurchasesPanel, { productId: "p-1" }) })),
  );
}

beforeEach(() => mocks.adminJson.mockReset());
afterEach(cleanup);

describe("PurchasesPanel (#939)", () => {
  it("AC1: reads the product's purchases and shows the newest receipt first, linked, with supplier and invoice number", async () => {
    renderPanel({ items: [receipt(3, { reference_note: "INV-77" }), receipt(2, { supplier_name: "Gənclik Opt" })], total: 2 });
    await screen.findByText("Latest purchase");
    const panel = screen.getByTestId("product-purchases");
    expect(String(mocks.adminJson.mock.calls[0][0])).toBe("/api/admin/products/p-1/purchases");
    const links = within(panel).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/admin/receipts/r-3", "/admin/receipts/r-2"]);
    expect(links[0].textContent).toBe("GR-2026-0003");
    expect(within(panel).getByText("Invoice No. INV-77")).toBeTruthy();
    expect(within(panel).getByText("Latest purchase")).toBeTruthy();
    expect(within(panel).getByText("Earlier purchases")).toBeTruthy();
    expect(within(panel).getByText("Gənclik Opt")).toBeTruthy();
    expect(within(panel).getAllByText("10 pcs")).toHaveLength(2);
  });

  it("AC1: says how many receipts there are only when more exist than are listed", async () => {
    renderPanel({ items: [1, 2, 3, 4, 5].map((n) => receipt(n)), total: 12 });
    expect((await screen.findByTestId("purchase-total")).textContent).toBe("12 receipts in total");
    cleanup();
    renderPanel({ items: [receipt(1)], total: 1 });
    await screen.findByText("Latest purchase");
    expect(screen.queryByTestId("purchase-total")).toBeNull();
  });

  it("AC2: a receipt with no supplier says so", async () => {
    renderPanel({ items: [receipt(1, { supplier_id: null, supplier_name: null })], total: 1 });
    expect(await screen.findByText("No supplier recorded")).toBeTruthy();
  });

  it("AC3: each line names its variant options, and a receipt shows every line of the product", async () => {
    renderPanel({
      items: [receipt(1, { lines: [
        { variant_id: "v-1", sku: "T-R-M", unit_of_measure: "pcs", options: ["Red", "M"], quantity: 4 },
        { variant_id: "v-2", sku: "T-B-L", unit_of_measure: "kg", options: ["Blue", "L"], quantity: 2 },
      ] })],
      total: 1,
    });
    expect(await screen.findByText(/Red · M/)).toBeTruthy();
    expect(screen.getByText(/Blue · L/)).toBeTruthy();
    expect(screen.getByText("2 kg")).toBeTruthy(); // a unit the owner typed is shown as typed
  });

  it("AC3: a variant with no options is named by its code, so two such variants can be told apart", async () => {
    renderPanel({
      items: [receipt(1, { lines: [
        { variant_id: "v-1", sku: "GG-BOX-001-XL", unit_of_measure: "pcs", options: [], quantity: 40 },
        { variant_id: "v-2", sku: "GG-BOX-001", unit_of_measure: "pcs", options: [], quantity: 40 },
      ] })],
      total: 1,
    });
    expect(await screen.findByText(/GG-BOX-001-XL ·/)).toBeTruthy();
    expect(screen.getByText(/^GG-BOX-001 ·/)).toBeTruthy();
  });

  it("AC4: with costs, shows the invoice cost, and the landed cost only when it differs", async () => {
    renderPanel({
      items: [receipt(1, { lines: [
        { variant_id: "v-1", sku: null, unit_of_measure: "pcs", options: ["Red"], quantity: 4, unit_cost: 5, landed_unit_cost: 5.5 },
        { variant_id: "v-2", sku: null, unit_of_measure: "pcs", options: ["Blue"], quantity: 2, unit_cost: 5, landed_unit_cost: 5 },
      ] })],
      total: 1,
    });
    await screen.findByText("Landed: 5.50 AZN");
    expect(screen.getAllByText("5.00 AZN")).toHaveLength(2);
    expect(screen.getAllByText(/^Landed:/)).toHaveLength(1);
    expect(screen.getByText("Includes its share of transport and other extra costs")).toBeTruthy();
  });

  it("AC4: without cost keys (no money.view) no price is shown", async () => {
    renderPanel({ items: [receipt(1)], total: 1 });
    await screen.findByText("10 pcs");
    expect(screen.getByTestId("product-purchases").textContent).not.toMatch(/AZN/);
    expect(screen.queryByText("Includes its share of transport and other extra costs")).toBeNull();
  });

  it("AC6: says when the cost was corrected after the newest receipt", async () => {
    renderPanel({ items: [receipt(1, { cost_corrected_at: "2026-12-20T09:00:00Z" })], total: 1 });
    expect((await screen.findByTestId("purchase-cost-corrected")).textContent).toBe("Cost corrected later (20.12.2026)");
  });

  it("AC7: with no posted receipt, says so and shows the opening cost, as one figure or a range", async () => {
    renderPanel({ items: [], total: 0, opening_cost_min: 8, opening_cost_max: 8 });
    expect(await screen.findByText("No goods receipt yet")).toBeTruthy();
    expect(screen.getByTestId("purchase-opening-cost").textContent).toBe("Opening cost: 8.00 AZN");
    cleanup();
    renderPanel({ items: [], total: 0, opening_cost_min: 8, opening_cost_max: 12.5 });
    expect((await screen.findByTestId("purchase-opening-cost")).textContent).toBe("Opening cost: 8.00 AZN – 12.50 AZN");
    cleanup();
    renderPanel({ items: [], total: 0 });
    await screen.findByText("No goods receipt yet");
    expect(screen.queryByTestId("purchase-opening-cost")).toBeNull();
  });

  it("AC9: an answer the panel cannot read says the read failed, inside the panel", async () => {
    renderPanel({} as ProductPurchasesResponse);
    expect((await screen.findByRole("alert")).textContent).toBe("Purchases could not be loaded");
  });

  it("landedDiffers compares whole qəpik, as the amounts are shown, and needs both costs", () => {
    const l = { variant_id: "v", sku: null, unit_of_measure: "pcs", options: [], quantity: 1 };
    expect(landedDiffers({ ...l, unit_cost: 5, landed_unit_cost: 5.004 })).toBe(false);
    expect(landedDiffers({ ...l, unit_cost: 5, landed_unit_cost: 5.01 })).toBe(true);
    expect(landedDiffers({ ...l, unit_cost: 5, landed_unit_cost: 5.007 })).toBe(true);
    expect(landedDiffers({ ...l, unit_cost: null, landed_unit_cost: 5 })).toBe(false);
    expect(landedDiffers(l)).toBe(false);
  });
});
