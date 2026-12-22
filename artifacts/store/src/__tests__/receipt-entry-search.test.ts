// @vitest-environment jsdom
// Fast entry on a goods receipt: satio/receipt-fast-entry technical document §9. "AC n" is its acceptance criterion.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
import type { Permission } from "@workspace/common";
import { BROWN, CANDLE, CODES, receiptApi } from "./helpers/receipt-api";

const mocks = vi.hoisted(() => ({ adminJson: vi.fn(), permissions: null as readonly string[] | null }));
vi.mock("@/lib/admin-fetch", async () => {
  const { ApiError } = await import("@/lib/api-client");
  return { adminJson: mocks.adminJson, AdminApiError: ApiError };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => {
  const TEXTS: Record<string, string> = {
    "Admin.Receipts.barcodeNotFound": "notfound:{code}", "Admin.Receipts.lineNotAdded": "failed:{name}",
    "Admin.Receipts.needsChoice": "choose:{code}", "Admin.Receipts.salePrice": "sale {price}",
  };
  return { useI18n: () => ({ t: (k: string) => TEXTS[k] ?? k, locale: "az" }) };
});
vi.mock("@/lib/hooks/useAdminRole", async () => {
  const { adminRoleFor } = await import("./helpers/admin-role");
  return { useAdminRole: () => (mocks.permissions ? adminRoleFor("staff", { permissions: mocks.permissions as readonly Permission[] }) : adminRoleFor("admin")) };
});
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin/receipts/r-1", vi.fn()],
  useRoute: () => [true, { id: "r-1" }],
}));

import ReceiptDetailPage from "@/pages/admin/ReceiptDetailPage";

let api = receiptApi();
const box = () => screen.getByRole<HTMLInputElement>("combobox", { name: "Admin.Receipts.scanBarcode" });
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const enter = () => fireEvent.submit(box().closest("form")!);
const options = () => screen.findAllByRole("option");
const selected = () => screen.queryAllByRole("option", { selected: true }).map((o) => o.textContent);
const savedIds = () => api.state.saved.map((l) => l.variant_id);
const pause = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const open = async () => {
  render(React.createElement(ReceiptDetailPage, {}));
  await screen.findByRole("combobox");
};

beforeEach(() => {
  api = receiptApi();
  mocks.adminJson.mockImplementation(api.adminJson);
  mocks.permissions = null;
});
afterEach(async () => {
  // Lines still on their way would set state after the test environment is gone.
  await waitFor(() => expect(screen.queryByText("Admin.Receipts.adding")).toBeNull());
  cleanup();
});

describe("finding a product by name", () => {
  it("AC 1, 2: lists the match while typing, with a searching text, and Enter adds it", async () => {
    await open();
    type(box(), "şam");
    expect(screen.getByText("Admin.Receipts.searching")).toBeTruthy();
    expect(await options()).toHaveLength(1);
    expect(screen.queryByText("Admin.Receipts.searching")).toBeNull();
    expect(screen.queryByText("Admin.BarcodePicker.title")).toBeNull();
    expect(api.state.saved).toEqual([]);
    enter();
    await waitFor(() => expect(api.state.saved).toEqual([{ variant_id: "v-candle", quantity: 1, sort_order: 1 }]));
    expect(api.state.calls.some((c) => c.includes("/inventory/scan/"))).toBe(false);
  });

  it("AC 3, 12, 13: with several matches Enter only highlights; the arrow chooses; SKUs and the sale price are told apart", async () => {
    await open();
    type(box(), "saat");
    const rows = await options();
    expect(rows.map((r) => /GG-WCH-001-(BLK|BRN)/.exec(r.textContent!)?.[0])).toEqual(["GG-WCH-001-BLK", "GG-WCH-001-BRN"]);
    expect(rows[0]!.textContent).toContain("sale 145.00 AZN");
    expect(screen.queryByText(/defaultVariant/)).toBeNull();
    expect(selected()).toEqual([]);
    enter();
    expect(selected()[0]).toContain("BLK");
    expect(box().getAttribute("aria-activedescendant")).toBe(rows[0]!.id);
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    expect(selected()[0]).toContain("BRN");
    enter();
    await waitFor(() => expect(savedIds()).toEqual([BROWN.variant_id]));
  });

  it("AC 4: Enter before the list opens it and adds nothing until the next Enter", async () => {
    await open();
    type(box(), "şam");
    enter();
    await options();
    expect(selected()).toHaveLength(1);
    await pause(250); // the pause of typing must not ask again or add
    expect(api.state.saved).toEqual([]);
    expect(api.state.calls.filter((c) => c.includes("lookup"))).toHaveLength(1);
    enter();
    await waitFor(() => expect(savedIds()).toEqual([CANDLE.variant_id]));
  });

  it("AC 5: matches of an older text are out of reach", async () => {
    await open();
    type(box(), "saat");
    await options();
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    type(box(), "saat x");
    expect(screen.getByRole("listbox").parentElement!.hasAttribute("inert")).toBe(true);
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    enter();
    expect(await screen.findByText("notfound:saat x")).toBeTruthy();
    expect(api.state.saved).toEqual([]);
  });

  it("drops an answer that comes after a newer text, and Esc closes the list before it clears the box", async () => {
    await open();
    let release = () => {};
    api.state.hold = new Promise((r) => { release = r; });
    type(box(), "saat");
    await waitFor(() => expect(api.state.calls.at(-1)).toContain("q=saat"));
    api.state.hold = null;
    type(box(), "şam");
    expect((await options())[0]!.textContent).toContain(CANDLE.title);
    release();
    await pause(10);
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(box().value).toBe("şam");
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(box().value).toBe("");
  });

  it("a click on a match adds it once and leaves the focus in the box", async () => {
    await open();
    type(box(), "saat");
    const row = (await options())[1]!;
    expect(fireEvent.mouseDown(row)).toBe(false); // prevented: the focus does not move
    fireEvent.click(row);
    fireEvent.click(row);
    await waitFor(() => expect(savedIds()).toEqual([BROWN.variant_id]));
    expect(document.activeElement).toBe(box());
  });
});

it("AC 18: a seller finds and adds a line, and no purchase cost is asked for or shown", async () => {
  mocks.permissions = ["stock.view", "stock.manage", "counter.view"];
  await open();
  type(box(), "şam");
  await options();
  type(screen.getByLabelText("Admin.Receipts.invoiceCost"), "4");
  enter();
  await waitFor(() => expect(api.state.saved).toMatchObject([{ variant_id: "v-candle", unit_cost: 4 }]));
  await screen.findByText("Line v-candle");
  expect(screen.queryByText("Admin.Receipts.unitCost")).toBeNull();
  expect(document.body.textContent).not.toContain("4.00 AZN");
});

it("AC 19: without the till's right nothing is asked while typing, and an exact barcode still adds", async () => {
  mocks.permissions = ["stock.view", "stock.manage"];
  await open();
  type(box(), "şam");
  await pause(250);
  expect(api.state.calls).toEqual(["GET /api/admin/receipts/r-1"]);
  enter();
  expect(await screen.findByText("notfound:şam")).toBeTruthy();
  type(box(), CODES.tower);
  enter();
  await waitFor(() => expect(savedIds()).toEqual(["v-tower"]));
  expect(api.state.calls.some((c) => c.includes("counter/lookup"))).toBe(false);
});
