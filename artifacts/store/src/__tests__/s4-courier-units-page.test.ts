// @vitest-environment jsdom
// S4 WP1: the courier units page (AC 7, 9). Staff receive units; only the owner sees amounts, marks units not
// returned and waives what is owed.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import CourierUnitsPage from "@/pages/admin/CourierUnitsPage";
import { jsonResponse as json } from "@/__tests__/helpers/http";

const mocks = vi.hoisted(() => ({ adminFetchSpy: vi.fn(), isAdmin: true }));
vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetchSpy }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
// One stable t(): the shared mock makes a new one on every render, which reloads the list on its own and
// would hide a missing refetch.
vi.mock("@/lib/i18n/context", () => { const i18n = { t: (k: string) => k, locale: "en" }; return { useI18n: () => i18n }; });
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor(mocks.isAdmin ? "admin" : "staff") }; });
vi.mock("wouter");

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

  it("refetches with no-store and updates the table immediately after receive (#783)", async () => {
    let items = [{ ...ROW, outstanding_quantity: 3, owed_amount: 0 }];
    mocks.adminFetchSpy.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        items = [{ ...ROW, outstanding_quantity: 2, owed_amount: 0 }];
        return json({ order_id: "order-0001", item_id: "item-1", outstanding_quantity: 2, owed_amount: 0 });
      }
      return json({ items });
    });

    render(React.createElement(CourierUnitsPage));
    expect(await screen.findByText("3")).toBeTruthy();

    fireEvent.click((await screen.findAllByRole("button", { name: "Admin.CourierUnits.receive" }))[0]);
    fireEvent.change(screen.getByLabelText("Admin.CourierUnits.quantityLabel"), { target: { value: "1" } });
    fireEvent.submit(screen.getByLabelText("Admin.CourierUnits.quantityLabel").closest("form")!);

    await waitFor(() => {
      expect(screen.getByText("2")).toBeTruthy();
      expect(screen.queryByText("3")).toBeNull();
    });
    const getCalls = mocks.adminFetchSpy.mock.calls.filter(([, init]) => !init?.method || init.method === "GET");
    expect(getCalls.length).toBeGreaterThanOrEqual(2);
    expect(getCalls[getCalls.length - 1]?.[1]).toEqual(expect.objectContaining({ cache: "no-store" }));
  });

  it("refetches with no-store and updates the table immediately after marking not returned (#783)", async () => {
    let items = [{ ...ROW, outstanding_quantity: 2, owed_amount: 0 }];
    mocks.adminFetchSpy.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        items = [{ ...ROW, outstanding_quantity: 1, owed_amount: 5.5 }];
        return json({ order_id: "order-0001", item_id: "item-1", outstanding_quantity: 1, owed_amount: 5.5 });
      }
      return json({ items });
    });

    render(React.createElement(CourierUnitsPage));
    expect(await screen.findByText("2")).toBeTruthy();

    fireEvent.click((await screen.findAllByRole("button", { name: "Admin.CourierUnits.notReturned" }))[0]);
    fireEvent.change(screen.getByLabelText("Admin.CourierUnits.quantityLabel"), { target: { value: "1" } });
    fireEvent.submit(screen.getByLabelText("Admin.CourierUnits.quantityLabel").closest("form")!);

    await waitFor(() => {
      const post = mocks.adminFetchSpy.mock.calls.find(([, init]) => init?.method === "POST");
      expect(post?.[0]).toBe("/api/admin/orders/order-0001/courier-units/not-returned");
      expect(screen.getByText("1")).toBeTruthy();
      expect(screen.queryByText("2")).toBeNull();
    });
    const getCalls = mocks.adminFetchSpy.mock.calls.filter(([, init]) => !init?.method || init.method === "GET");
    expect(getCalls.length).toBeGreaterThanOrEqual(2);
    expect(getCalls[getCalls.length - 1]?.[1]).toEqual(expect.objectContaining({ cache: "no-store" }));
  });

  const receiveOne = async () => {
    fireEvent.click((await screen.findAllByRole("button", { name: "Admin.CourierUnits.receive" }))[0]);
    fireEvent.change(screen.getByLabelText("Admin.CourierUnits.quantityLabel"), { target: { value: "1" } });
    fireEvent.submit(screen.getByLabelText("Admin.CourierUnits.quantityLabel").closest("form")!);
  };

  it("shows the returned count before the refetch answers (#783)", async () => {
    let gets = 0;
    mocks.adminFetchSpy.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({ outstanding_quantity: 2, owed_amount: 0 });
      if (gets++ > 0) return new Promise<Response>(() => {});
      return json({ items: [{ ...ROW, outstanding_quantity: 3, owed_amount: 0 }] });
    });

    render(React.createElement(CourierUnitsPage));
    await receiveOne();

    expect(await screen.findByText("2")).toBeTruthy();
    expect(screen.queryByText("3")).toBeNull();
  });

  it("refetches when the answer to the write is lost (#783)", async () => {
    let count = 3;
    mocks.adminFetchSpy.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        count = 2;
        throw new Error("network");
      }
      return json({ items: [{ ...ROW, outstanding_quantity: count, owed_amount: 0 }] });
    });

    render(React.createElement(CourierUnitsPage));
    await receiveOne();

    expect(await screen.findByText("2")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("Admin.Common.networkError");
  });
});
