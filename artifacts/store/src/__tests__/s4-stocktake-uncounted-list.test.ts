// @vitest-environment jsdom
// S4 AC 17 and AC 20 (screens): a count is opened full or partial with no posting date; a full count's review page
// shows the "0 sayılacaq" list and posts only after the owner's tick, sending each item it confirmed with the quantity
// shown (audit finding 2: a quantity changed since the tick is refused with ST082).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import StocktakeVariancePage from "@/pages/admin/StocktakeVariancePage";
import { NewStocktakeModal } from "@/components/admin/NewStocktakeModal";

const mocks = vi.hoisted(() => ({ adminJson: vi.fn(), setLocation: vi.fn() }));
const T: Record<string, string> = {
  "Admin.StocktakeScope.uncountedConfirm": "I confirm {count} set to 0",
  "Admin.StockCost.required": "No cost for: {items}",
};

vi.mock("@/lib/admin-fetch", () => ({ adminJson: mocks.adminJson }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => T[k] ?? k, locale: "en" }) }));
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin/stocktakes/st-1/review", mocks.setLocation],
}));

const item = {
  variant_id: "v1", sku: "SKU-1", product_title: "Mug", category_name: null, scan_count: 1, resolution_status: "single",
  counted_quantity: 4, snapshot_on_hand: 5, current_on_hand: 5, variance_quantity: -1, unit_cost: 2, opening_unit_cost: null,
  variance_value: -2, is_unvalued: false, has_interleaved_movements: false, contributing_lines: [],
};
const variance = (isFull: boolean) => ({
  stocktake: { id: "st-1", stocktake_number: "ST-1", title: "Week count", status: "draft", is_opening_count: false, is_full: isFull, posting_date: null, notes: null },
  items: [item],
  summary: { shrinkage_value: -2, unvalued_shrinkage_units: 0, total_items_counted: 1, discrepant_items_count: 1, uncounted_variants_count: 2, unresolved_conflicts_count: 0 },
});
const uncounted = { items: [
  { variant_id: "v8", sku: "SKU-8", title: "Plate", on_hand: 3 },
  { variant_id: "v9", sku: null, title: "Bowl", on_hand: -1 },
] };
const refusal = (body: unknown) => Object.assign(new Error("refused"), { body });

const postButton = () => screen.getByRole("button", { name: "Admin.Stocktakes.postStocktake" }) as HTMLButtonElement;
const postAndConfirm = () => {
  fireEvent.click(postButton());
  fireEvent.click(screen.getByRole("button", { name: "Admin.Common.confirm" }));
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("S4 AC 20: the full count's \"0 sayılacaq\" list", () => {
  it("lists the uncounted items and posts only after the tick, with the confirmed items and their quantities", async () => {
    mocks.adminJson.mockResolvedValueOnce(variance(true)).mockResolvedValueOnce(uncounted).mockResolvedValueOnce({ success: true });
    render(React.createElement(StocktakeVariancePage, { id: "st-1" }));

    expect(await screen.findByText("Plate")).toBeTruthy();
    expect(screen.getByText("Bowl")).toBeTruthy();
    expect(mocks.adminJson).toHaveBeenCalledWith("/api/admin/stocktakes/st-1/uncounted");
    expect(postButton().disabled).toBe(true);

    fireEvent.click(screen.getByLabelText("I confirm 2 set to 0"));
    expect(postButton().disabled).toBe(false);
    postAndConfirm();

    await waitFor(() =>
      expect(mocks.adminJson).toHaveBeenCalledWith("/api/admin/stocktakes/st-1/post", {
        method: "POST",
        body: JSON.stringify({ confirmed_uncounted: [{ variant_id: "v8", on_hand: 3 }, { variant_id: "v9", on_hand: -1 }] }),
      }),
    );
    expect(mocks.setLocation).toHaveBeenCalledWith("/admin/stocktakes");
  });

  it("shows the changed list again and clears the tick when the post is refused (ST082, G-S4-7)", async () => {
    mocks.adminJson
      .mockResolvedValueOnce(variance(true))
      .mockResolvedValueOnce(uncounted)
      .mockRejectedValueOnce(refusal({ error: "uncounted_not_confirmed", code: "ST082", items: [{ variant_id: "v7", sku: "SKU-7", title: "Cup", on_hand: 1 }] }));
    render(React.createElement(StocktakeVariancePage, { id: "st-1" }));
    fireEvent.click(await screen.findByLabelText("I confirm 2 set to 0"));
    postAndConfirm();

    expect(await screen.findByText("Admin.StocktakeScope.listChanged")).toBeTruthy();
    expect(screen.getByText("Cup")).toBeTruthy();
    expect(screen.queryByText("Plate")).toBeNull();
    expect((screen.getByLabelText("I confirm 1 set to 0") as HTMLInputElement).checked).toBe(false);
    expect(postButton().disabled).toBe(true);
  });

  it("tells the owner to enter the cost on the product page first when posting meets ST060", async () => {
    mocks.adminJson
      .mockResolvedValueOnce(variance(false))
      .mockRejectedValueOnce(refusal({ error: "cost_required", code: "ST060", items: [{ variant_id: "v1", sku: "SKU-1", title: "Mug" }] }));
    render(React.createElement(StocktakeVariancePage, { id: "st-1" }));
    await screen.findAllByText("Mug");
    postAndConfirm();

    expect(await screen.findByText("No cost for: Mug")).toBeTruthy();
  });

  it("a partial count fetches no list and posts with no body", async () => {
    mocks.adminJson.mockResolvedValueOnce(variance(false)).mockResolvedValueOnce({ success: true });
    render(React.createElement(StocktakeVariancePage, { id: "st-1" }));
    await screen.findAllByText("Mug");
    expect(screen.queryByText(/Admin\.StocktakeScope\.uncountedTitle/)).toBeNull();
    postAndConfirm();

    await waitFor(() => expect(mocks.adminJson).toHaveBeenCalledWith("/api/admin/stocktakes/st-1/post", { method: "POST" }));
    expect(mocks.adminJson).not.toHaveBeenCalledWith("/api/admin/stocktakes/st-1/uncounted");
  });
});

describe("S4 AC 17 and AC 20: opening a count", () => {
  it("sends the full or partial choice and never a posting date", async () => {
    const onCreated = vi.fn();
    mocks.adminJson.mockResolvedValueOnce({ id: "st-new" });
    render(React.createElement(NewStocktakeModal, { open: true, canOpeningCount: true, onClose: vi.fn(), onCreated }));

    expect(screen.queryByLabelText(/posting/i)).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Admin.Stocktakes.titlePlaceholder"), { target: { value: "Year end" } });
    fireEvent.click(screen.getByRole("radio", { name: "Admin.StocktakeScope.full" }));
    expect(screen.getByText("Admin.StocktakeScope.fullHint")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Admin.Stocktakes.startCounting" }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("st-new"));
    const sent = JSON.parse(mocks.adminJson.mock.calls[0][1].body as string);
    expect(sent).toEqual({ title: "Year end", is_opening_count: false, is_full: true });
  });
});
