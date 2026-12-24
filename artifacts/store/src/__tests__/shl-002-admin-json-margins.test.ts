// @vitest-environment jsdom
import { describe, it, expect, expectTypeOf, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import type { adminJson as RealAdminJson } from "@/lib/admin-fetch";

const mocks = vi.hoisted(() => ({
  adminJson: vi.fn(),
  isAdmin: true,
}));

vi.mock("@/lib/admin-fetch", () => ({ adminJson: mocks.adminJson }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor(mocks.isAdmin ? "admin" : "staff") }; });
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: () => ({
      select: () => Promise.resolve({ data: [{ id: "cat-1", slug: "electronics" }] }),
    }),
  }),
}));

import MarginReportPage, {
  parseMarginReportResponse,
  type MarginReportResponse,
} from "@/pages/admin/MarginReportPage";

function makeVariant(
  variant_id: string,
  product_title: string,
  sku: string,
  category_name: string | null,
  revenue: number,
  cogs: number,
) {
  const gross_margin = Number((revenue - cogs).toFixed(2));
  const margin_percent = revenue > 0 ? Number(((gross_margin / revenue) * 100).toFixed(2)) : 0;
  return {
    variant_id,
    sku,
    product_id: `prod-${variant_id}`,
    product_title,
    category_id: category_name ? "cat-1" : null,
    category_name,
    revenue,
    cogs,
    gross_margin,
    margin_percent,
    units_sold: 4,
    unpriced_units_out: 0,
  };
}

const REAL_MARGINS_PAYLOAD: MarginReportResponse = {
  start_date: "2026-11-01T00:00:00Z",
  end_date: "2026-12-01T23:59:59Z",
  total_revenue: 1200,
  total_cogs: 800,
  total_gross_margin: 400,
  total_margin_percent: 33.33,
  total_units_sold: 12,
  total_unpriced_units: 1,
  unpriced_units_out: 1,
  variants: [
    makeVariant("v1", "Wireless Mouse", "WM-01", "Peripherals", 600, 300),
    makeVariant("v2", "USB-C Hub", "UC-02", "Accessories", 400, 250),
    makeVariant("v3", "Clearance Cable", "CC-03", "Cables", 200, 250),
  ],
  categories: [
    { category_id: "cat-1", category_name: "Peripherals", revenue: 600, cogs: 300, gross_margin: 300, margin_percent: 50, units_sold: 4, unpriced_units_out: 0 },
    { category_id: "cat-2", category_name: "Accessories", revenue: 400, cogs: 250, gross_margin: 150, margin_percent: 37.5, units_sold: 4, unpriced_units_out: 0 },
    { category_id: "cat-3", category_name: "Cables", revenue: 200, cogs: 250, gross_margin: -50, margin_percent: -25, units_sold: 4, unpriced_units_out: 1 },
  ],
  // Simulate margins.ts overlap where all 3 variants appear in both best_contributors and worst_contributors
  best_contributors: [
    makeVariant("v1", "Wireless Mouse", "WM-01", "Peripherals", 600, 300),
    makeVariant("v2", "USB-C Hub", "UC-02", "Accessories", 400, 250),
    makeVariant("v3", "Clearance Cable", "CC-03", "Cables", 200, 250),
  ],
  worst_contributors: [
    makeVariant("v3", "Clearance Cable", "CC-03", "Cables", 200, 250),
    makeVariant("v2", "USB-C Hub", "UC-02", "Accessories", 400, 250),
    makeVariant("v1", "Wireless Mouse", "WM-01", "Peripherals", 600, 300),
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isAdmin = true;
});
afterEach(() => cleanup());

describe("SHL-002 & STK-008: typed adminJson & MarginReportPage", () => {
  it("adminJson<T> returns Promise<T> (defaulting to unknown, never any)", () => {
    expectTypeOf<typeof RealAdminJson>().returns.toEqualTypeOf<Promise<unknown>>();
    type SupplierRes = Awaited<ReturnType<typeof RealAdminJson<{ id: string }[]>>>;
    expectTypeOf<SupplierRes>().toEqualTypeOf<{ id: string }[]>();
  });

  it("parseMarginReportResponse keeps best and worst contributor lists disjoint", () => {
    const parsed = parseMarginReportResponse(REAL_MARGINS_PAYLOAD);
    expect(parsed).not.toBeNull();
    expect(parsed!.topContributors.map((c) => c.variant_id)).toEqual(["v1", "v2"]);
    expect(parsed!.bottomContributors.map((c) => c.variant_id)).toEqual(["v3"]);

    const allPositive: MarginReportResponse = {
      ...REAL_MARGINS_PAYLOAD,
      variants: [
        makeVariant("a", "Item A", "A1", "Cat", 200, 100),
        makeVariant("b", "Item B", "B1", "Cat", 150, 100),
      ],
      best_contributors: [
        makeVariant("a", "Item A", "A1", "Cat", 200, 100),
        makeVariant("b", "Item B", "B1", "Cat", 150, 100),
      ],
      worst_contributors: [
        makeVariant("b", "Item B", "B1", "Cat", 150, 100),
        makeVariant("a", "Item A", "A1", "Cat", 200, 100),
      ],
    };
    const posParsed = parseMarginReportResponse(allPositive)!;
    const topIds = new Set(posParsed.topContributors.map((c) => c.variant_id));
    expect(posParsed.bottomContributors.some((c) => topIds.has(c.variant_id))).toBe(false);
  });

  it("MarginReportPage renders KPIs, categories, disjoint contributors, and sortable variants", async () => {
    mocks.adminJson.mockResolvedValueOnce(REAL_MARGINS_PAYLOAD);

    render(React.createElement(MarginReportPage));

    await waitFor(() => {
      expect(screen.getByText(/^1\s200\.00 AZN$/)).toBeTruthy();
      expect(screen.getByText("800.00 AZN")).toBeTruthy();
      expect(screen.getAllByText("400.00 AZN").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText("33.3%")).toBeTruthy();
    });

    const topSection = screen.getByRole("region", { name: "Admin.Margins.topContributors" });
    const bottomSection = screen.getByRole("region", { name: "Admin.Margins.bottomContributors" });
    expect(within(topSection).getByText("Wireless Mouse")).toBeTruthy();
    expect(within(topSection).getByText("Peripherals")).toBeTruthy();
    expect(within(topSection).queryByText("Clearance Cable")).toBeNull();
    expect(within(bottomSection).getByText("Clearance Cable")).toBeTruthy();
    expect(within(bottomSection).queryByText("Wireless Mouse")).toBeNull();

    // Full sortable variants table contains all 3 products and sorts by margin %
    const productsRegion = screen.getByRole("region", { name: "Admin.Nav.products" });
    const marginPctBtn = within(productsRegion).getByRole("button", { name: "Admin.Margins.marginPercent" });
    fireEvent.click(marginPctBtn); // desc: 50%, 37.5%, -25%
    let rows = within(productsRegion).getAllByRole("row").slice(1);
    expect(rows[0].textContent).toContain("Wireless Mouse");
    fireEvent.click(marginPctBtn); // asc: -25%, 37.5%, 50%
    rows = within(productsRegion).getAllByRole("row").slice(1);
    expect(rows[0].textContent).toContain("Clearance Cable");
  });

  it("MarginReportPage surfaces load errors with retry instead of empty state", async () => {
    mocks.adminJson.mockRejectedValueOnce(new Error("RPC timeout"));
    mocks.adminJson.mockResolvedValueOnce(REAL_MARGINS_PAYLOAD);

    render(React.createElement(MarginReportPage));

    await waitFor(() => {
      const alert = screen.getByRole("alert");
      expect(alert.textContent).toContain("RPC timeout");
    });
    expect(screen.queryByText("Admin.Margins.empty")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.retry" }));
    await waitFor(() => {
      expect(screen.getByText(/^1\s200\.00 AZN$/)).toBeTruthy();
    });
  });
});
