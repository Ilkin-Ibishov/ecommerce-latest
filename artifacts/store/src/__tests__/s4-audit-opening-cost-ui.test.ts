// @vitest-environment jsdom
// S4 audit findings 1 and 4 (screens): on the opening count's review page a cost of 0 needs the "pulsuz" tick, an
// item that already has a cost keeps it and takes no opening cost, and a refused save names the items.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import StocktakeVariancePage from "@/pages/admin/StocktakeVariancePage";

const mocks = vi.hoisted(() => ({ adminJson: vi.fn(), setLocation: vi.fn() }));
const T: Record<string, string> = {
  "Admin.Stocktakes.openingCostZeroNeedsTick": "0 for {name} needs the tick",
  "Admin.Stocktakes.openingCostHasCost": "Already has a cost: {items}",
  "Admin.Stocktakes.missingCostNotice": "{count} without a cost",
  "Admin.Variants.costFree": "Free",
};

vi.mock("@/lib/admin-fetch", () => ({ adminJson: mocks.adminJson }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => T[k] ?? k, locale: "en" }) }));
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin/stocktakes/st-open/review", mocks.setLocation],
}));

const line = (variant_id: string, product_title: string, extra: Record<string, unknown>) => ({
  variant_id, sku: `SKU-${variant_id}`, product_title, category_name: null, scan_count: 1, resolution_status: "single",
  counted_quantity: 4, snapshot_on_hand: 0, current_on_hand: 0, variance_quantity: 4, unit_cost: 0, opening_unit_cost: null,
  opening_cost_is_free: false, has_cost: false, variance_value: 0, is_unvalued: true, has_interleaved_movements: false,
  contributing_lines: [], ...extra,
});
const variance = {
  stocktake: { id: "st-open", stocktake_number: "ST-1", title: "Go-live", status: "draft", is_opening_count: true, posting_date: null, notes: null },
  items: [
    line("v1", "Sample", {}),
    line("v2", "Kettle", { has_cost: true, unit_cost: 7, variance_value: 28, is_unvalued: false }),
  ],
  summary: { shrinkage_value: 0, unvalued_shrinkage_units: 0, total_items_counted: 2, discrepant_items_count: 2, uncounted_variants_count: 0, unresolved_conflicts_count: 0 },
};
const refusal = (body: unknown) => Object.assign(new Error("refused"), { body });
const save = () => fireEvent.click(screen.getAllByRole("button", { name: /Admin\.Common\.save/i })[0]);

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("S4 audit findings 1 and 4: the opening count's costs", () => {
  it("an item with a cost of its own shows it, takes no input and is not missing a cost", async () => {
    mocks.adminJson.mockResolvedValueOnce(variance);
    render(React.createElement(StocktakeVariancePage, { id: "st-open" }));
    expect(await screen.findByText("Kettle")).toBeTruthy();

    expect(screen.queryByLabelText("Admin.Receipts.unitCost Kettle")).toBeNull();
    expect(screen.getByText("Admin.Stocktakes.keepsOwnCost")).toBeTruthy();
    expect(screen.getByLabelText("Admin.Receipts.unitCost Sample")).toBeTruthy();
    expect(screen.getByText("1 without a cost")).toBeTruthy();
  });

  it("refuses 0 without the tick before sending, and sends the tick with 0", async () => {
    mocks.adminJson.mockResolvedValueOnce(variance).mockResolvedValueOnce({ success: true, count: 1 }).mockResolvedValueOnce(variance);
    render(React.createElement(StocktakeVariancePage, { id: "st-open" }));
    fireEvent.change(await screen.findByLabelText("Admin.Receipts.unitCost Sample"), { target: { value: "0" } });
    save();

    expect(await screen.findByText("0 for Sample needs the tick")).toBeTruthy();
    expect(mocks.adminJson).not.toHaveBeenCalledWith("/api/admin/stocktakes/st-open/opening-costs", expect.anything());

    fireEvent.click(screen.getByLabelText("Free Sample"));
    save();
    await waitFor(() =>
      expect(mocks.adminJson).toHaveBeenCalledWith("/api/admin/stocktakes/st-open/opening-costs", {
        method: "POST",
        body: JSON.stringify({ costs: [{ variant_id: "v1", opening_unit_cost: 0, cost_is_free: true }] }),
      }),
    );
  });

  it("names the items when the save is refused because they already have a cost (ST062)", async () => {
    mocks.adminJson
      .mockResolvedValueOnce(variance)
      .mockRejectedValueOnce(refusal({ error: "cost_immutable", code: "ST062", items: [{ variant_id: "v1", sku: "SKU-v1", title: "Sample" }] }));
    render(React.createElement(StocktakeVariancePage, { id: "st-open" }));
    fireEvent.change(await screen.findByLabelText("Admin.Receipts.unitCost Sample"), { target: { value: "3" } });
    save();

    expect(await screen.findByText("Already has a cost: Sample")).toBeTruthy();
  });
});
