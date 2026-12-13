// @vitest-environment jsdom
// S4 WP1: the courier units page (AC 7, 9). Staff receive units; only the owner sees amounts, marks units not
// returned and waives what is owed.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import CourierUnitsPage from "@/pages/admin/CourierUnitsPage";

const mocks = vi.hoisted(() => ({ adminFetchSpy: vi.fn(), isAdmin: true }));
vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetchSpy }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));
vi.mock("@/lib/hooks/useAdminRole", () => ({ useAdminRole: () => ({ isAdmin: mocks.isAdmin }) }));
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
}));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const ROW = { order_id: "order-0001", item_id: "item-1", product_title_snapshot: "Shirt", outstanding_quantity: 2,
  owed_amount: 3.33, customer_name: "Aysel" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isAdmin = true;
  mocks.adminFetchSpy.mockImplementation(async (url: string, init?: RequestInit) =>
    init?.method === "POST" ? json({ outstanding_quantity: 1 }) : json({ items: [ROW] }));
});
afterEach(() => cleanup());

describe("CourierUnitsPage", () => {
  it("shows the owner the amount owed and every step", async () => {
    render(React.createElement(CourierUnitsPage));
    expect((await screen.findAllByText("Admin.CourierUnits.owedValue")).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "Admin.CourierUnits.notReturned" }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "Admin.CourierUnits.waive" }).length).toBeGreaterThan(0);
  });

  it("gives staff only the receive step and receives units for the line", async () => {
    mocks.isAdmin = false;
    render(React.createElement(CourierUnitsPage));
    const receive = await screen.findAllByRole("button", { name: "Admin.CourierUnits.receive" });
    expect(screen.queryByRole("button", { name: "Admin.CourierUnits.notReturned" })).toBeNull();
    expect(screen.queryByText("Admin.CourierUnits.owedValue")).toBeNull();
    fireEvent.click(receive[0]);
    fireEvent.change(screen.getByLabelText("Admin.CourierUnits.quantityLabel"), { target: { value: "1" } });
    fireEvent.submit(screen.getByLabelText("Admin.CourierUnits.quantityLabel").closest("form")!);
    await waitFor(() => {
      const post = mocks.adminFetchSpy.mock.calls.find(([, init]) => init?.method === "POST");
      expect(post?.[0]).toBe("/api/admin/orders/order-0001/courier-units/receive");
      expect(JSON.parse(String(post?.[1]?.body))).toEqual({ item_id: "item-1", quantity: 1 });
    });
  });

  it("names a refused step", async () => {
    mocks.adminFetchSpy.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === "POST" ? json({ error: "courier_units_exceeded" }, 409) : json({ items: [ROW] }));
    render(React.createElement(CourierUnitsPage));
    fireEvent.click((await screen.findAllByRole("button", { name: "Admin.CourierUnits.receive" }))[0]);
    fireEvent.submit(screen.getByLabelText("Admin.CourierUnits.quantityLabel").closest("form")!);
    expect((await screen.findByRole("alert")).textContent).toBe("Admin.CourierUnits.err_courier_units_exceeded");
  });
});
