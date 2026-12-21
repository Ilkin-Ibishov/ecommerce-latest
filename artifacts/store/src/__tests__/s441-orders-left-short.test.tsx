// @vitest-environment jsdom
// #441: an open order whose holds on hand no longer covers is shown as short (oldest order first), and the
// write-off, stocktake and till screens name the orders a change leaves short before the user confirms.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { ordersLeftShort, shortOrderLabel, type HoldQueueRow } from "@/lib/queries/order-hold-queue";
import { stocktakeStockChanges } from "@/pages/admin/stocktake-variance/stock-changes";
import type { StocktakeVarianceResponse } from "@/pages/admin/stocktake-variance/types";
import { jsonResponse as json } from "@/__tests__/helpers/http";

const ORDER_OLD = "aaaaaaaa-0000-4000-8000-000000000001";
const ORDER_NEW = "bbbbbbbb-0000-4000-8000-000000000002";

const mocks = vi.hoisted(() => ({
  adminFetch: vi.fn(),
  queueRows: [] as unknown[],
  queueFilter: vi.fn(),
  slowNext: null as Promise<{ data: unknown[]; error: null }> | null,
}));
vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetch }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("wouter");
vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => `${k} {orders}{count}`, locale: "en" }),
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: (table: string) => {
      const slow = mocks.slowNext;
      mocks.slowNext = null;
      const result = slow ?? Promise.resolve({ data: table === "order_hold_queue" ? mocks.queueRows : [], error: null });
      const builder = {
        select: () => builder,
        eq: (col: string, val: unknown) => { mocks.queueFilter(col, val); return result; },
        in: (col: string, val: unknown) => { mocks.queueFilter(col, val); return result; },
      };
      return builder;
    },
  }),
}));

import { StockCell } from "@/components/admin/StockCell";
import { ReservedTakeConfirm } from "@/components/admin/counter/ReservedTakeConfirm";
import { OrderMarkBadges } from "@/components/admin/order-desk/OrderMarkBadges";
import { OrderMarkNotices } from "@/pages/admin/order-detail/OrderMarkNotices";
import type { OrderMarkRow } from "@/lib/queries/order-desk";

// V1 on hand 5: the old order holds 3, the new one 2 (all covered).
const queue = (onHand = 5): HoldQueueRow[] => [
  { variant_id: "v1", order_id: ORDER_NEW, quantity: 2, held_before: 3, on_hand: onHand },
  { variant_id: "v1", order_id: ORDER_OLD, quantity: 3, held_before: 0, on_hand: onHand },
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.queueRows = queue();
  mocks.slowNext = null;
});
afterEach(() => cleanup());

describe("#441 ordersLeftShort (oldest order keeps its units)", () => {
  it("a drop within the free units leaves nobody short", () => {
    expect(ordersLeftShort([...queue(7)], [{ variant_id: "v1", delta: -2 }])).toEqual([]);
  });

  it("a write-off below the holds takes the newest order's units first", () => {
    expect(ordersLeftShort(queue(), [{ variant_id: "v1", delta: -1 }])).toEqual([ORDER_NEW]);
    expect(ordersLeftShort(queue(), [{ variant_id: "v1", delta: -4 }])).toEqual([ORDER_OLD, ORDER_NEW]);
  });

  it("an order already short is named only when the change takes more of it", () => {
    expect(ordersLeftShort(queue(3), [{ variant_id: "v1", delta: 0 }])).toEqual([]);
    expect(ordersLeftShort(queue(3), [{ variant_id: "v1", delta: -1 }])).toEqual([ORDER_OLD]);
  });

  it("a deposit hold (no order) still takes its place in the queue but is never named", () => {
    const rows: HoldQueueRow[] = [
      { variant_id: "v2", order_id: null, quantity: 1, held_before: 0, on_hand: 2 },
      { variant_id: "v2", order_id: ORDER_NEW, quantity: 1, held_before: 1, on_hand: 2 },
    ];
    expect(ordersLeftShort(rows, [{ variant_id: "v2", delta: -1 }])).toEqual([ORDER_NEW]);
  });

  it("a save that sets on hand uses the database's on hand, not the figure the list showed", () => {
    // The list showed 5 but a receipt brought on hand to 9; setting 4 still leaves the newer order short 1.
    expect(ordersLeftShort(queue(9), [{ variant_id: "v1", target: 4 }])).toEqual([ORDER_NEW]);
    expect(ordersLeftShort(queue(9), [{ variant_id: "v1", target: 6 }])).toEqual([]);
  });

  it("other variants keep their on hand, and the label is the order list's short number", () => {
    expect(ordersLeftShort(queue(), [{ variant_id: "v9", delta: -5 }])).toEqual([]);
    expect(shortOrderLabel(ORDER_OLD)).toBe("#AAAAAAAA");
  });
});

describe("#441 stocktakeStockChanges", () => {
  const data = (status: "draft" | "posted", isFull: boolean) =>
    ({
      stocktake: { id: "s", stocktake_number: "1", title: "", status, is_opening_count: false, is_full: isFull, posting_date: null, notes: null },
      items: [
        { variant_id: "v1", variance_quantity: -2 },
        { variant_id: "v2", variance_quantity: 3 },
      ],
      summary: {},
    }) as unknown as StocktakeVarianceResponse;

  it("posts the counted drops, and on a full count sets the uncounted items to 0", () => {
    const uncounted = [{ variant_id: "v3", sku: null, title: null, on_hand: 4 }, { variant_id: "v4", sku: null, title: null, on_hand: 0 }];
    expect(stocktakeStockChanges(data("draft", false), uncounted)).toEqual([{ variant_id: "v1", delta: -2 }]);
    expect(stocktakeStockChanges(data("draft", true), uncounted)).toEqual([
      { variant_id: "v1", delta: -2 },
      { variant_id: "v3", delta: -4 },
    ]);
    expect(stocktakeStockChanges(data("posted", true), uncounted)).toEqual([]);
  });
});

describe("#441 order marks", () => {
  const mark = (short: number) => ({ order_id: ORDER_NEW, source: "web", short_units: short }) as unknown as OrderMarkRow;

  it("shows a short badge on the order list, and none when the order is covered", () => {
    const { container } = render(<OrderMarkBadges mark={mark(2)} />);
    expect(container.textContent).toContain("Admin.OrderDesk.markShort");
    cleanup();
    const covered = render(<OrderMarkBadges mark={mark(0)} />);
    expect(covered.container.textContent).not.toContain("Admin.OrderDesk.markShort");
  });

  it("the order page says how many units are short before phone confirmation and courier assignment", () => {
    render(<OrderMarkNotices mark={mark(2)} total={20} />);
    expect(screen.getByText(/Admin\.OrderDesk\.shortNotice/).textContent).toContain("2");
  });
});

describe("#441 the till names the orders a sale with reserved units leaves short", () => {
  it("names the newest order when the sale takes one reserved unit", async () => {
    // On hand 7, holds 5: a cart of 3 takes the 2 free units and 1 reserved unit.
    mocks.queueRows = queue(7);
    render(
      <ReservedTakeConfirm takes={[{ variant_id: "v1", title: "Shirt", units: 1, quantity: 3 }]} confirmed={false} disabled={false} onConfirmedChange={() => {}} />,
    );
    const names = await screen.findByTestId("orders-left-short");
    expect(names.textContent).toContain("#BBBBBBBB");
    expect(names.textContent).not.toContain("#AAAAAAAA");
    expect(mocks.queueFilter).toHaveBeenCalledWith("variant_id", ["v1"]);
  });
});

describe("#441 the quick stock edit names the orders a write-off leaves short", () => {
  function openEditor(initialStock = 5) {
    const onSaved = vi.fn();
    render(React.createElement(StockCell, { productId: "p-1", initialStock, variantCount: 1, onSaved }));
    fireEvent.click(screen.getByRole("button", { name: String(initialStock) }));
    return onSaved;
  }

  it("names the order and changes nothing, then a second save confirms", async () => {
    mocks.adminFetch.mockResolvedValueOnce(json({ success: true, stock: 4 }));
    const onSaved = openEditor();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "4" } });
    fireEvent.click(screen.getByTitle(/Admin\.StockCell\.saveTitle/));

    const names = await screen.findByTestId("orders-left-short");
    expect(names.textContent).toContain("#BBBBBBBB");
    expect(mocks.queueFilter).toHaveBeenCalledWith("product_id", "p-1");
    expect(mocks.adminFetch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTitle(/Admin\.StockCell\.saveTitle/));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("p-1", 4));
    expect(mocks.adminFetch).toHaveBeenCalledTimes(1);
  });

  it("checks against the database's on hand when the list shows an old figure", async () => {
    // The list shows 5, a receipt since brought on hand to 9 and orders hold 5; setting 6 above the list figure
    // leaves nobody short, setting 4 below it leaves the newer order short.
    mocks.queueRows = queue(9);
    openEditor(5);
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "4" } });
    fireEvent.click(screen.getByTitle(/Admin\.StockCell\.saveTitle/));
    expect((await screen.findByTestId("orders-left-short")).textContent).toContain("#BBBBBBBB");
    expect(mocks.adminFetch).not.toHaveBeenCalled();
  });

  it("does not save when the user cancels while the orders are being checked", async () => {
    let answer: (v: { data: unknown[]; error: null }) => void = () => {};
    mocks.queueRows = [];
    const slow = new Promise<{ data: unknown[]; error: null }>((resolve) => { answer = resolve; });
    mocks.slowNext = slow;
    const onSaved = openEditor();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "4" } });
    fireEvent.click(screen.getByTitle(/Admin\.StockCell\.saveTitle/));
    fireEvent.keyDown(screen.getByRole("spinbutton"), { key: "Escape" });
    answer({ data: [], error: null });
    await new Promise((r) => setTimeout(r, 20));
    expect(mocks.adminFetch).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("does not save a reason the user changed while the orders were being checked", async () => {
    let answer: (v: { data: unknown[]; error: null }) => void = () => {};
    mocks.slowNext = new Promise((resolve) => { answer = resolve; });
    openEditor();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "4" } });
    fireEvent.click(screen.getByTitle(/Admin\.StockCell\.saveTitle/));
    fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "damage_write_off" } });
    answer({ data: [], error: null });
    await new Promise((r) => setTimeout(r, 20));
    expect(mocks.adminFetch).not.toHaveBeenCalled();
  });

  it("the till says when it could not check the orders", async () => {
    mocks.slowNext = Promise.reject(new Error("offline"));
    mocks.slowNext.catch(() => undefined);
    render(
      <ReservedTakeConfirm takes={[{ variant_id: "v1", title: "Shirt", units: 1, quantity: 3 }]} confirmed={false} disabled={false} onConfirmedChange={() => {}} />,
    );
    expect(await screen.findByText(/Admin\.OrderDesk\.ordersLeftShortUnknown/)).toBeTruthy();
  });

  it("saves at once when no order is left short", async () => {
    mocks.queueRows = queue(9);
    mocks.adminFetch.mockResolvedValueOnce(json({ success: true, stock: 7 }));
    const onSaved = openEditor(9);
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "7" } });
    fireEvent.click(screen.getByTitle(/Admin\.StockCell\.saveTitle/));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("p-1", 7));
    expect(screen.queryByTestId("orders-left-short")).toBeNull();
  });
});
