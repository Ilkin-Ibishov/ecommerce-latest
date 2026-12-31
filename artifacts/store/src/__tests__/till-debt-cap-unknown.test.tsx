// @vitest-environment jsdom
// #918: when the store's debt cap cannot be read, the till says so in a muted line instead of showing no warning.
import { describe, it, expect, afterEach, vi } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";
import type { StoreDebtCap, TillCustomer } from "@/components/admin/counter/till-customers";

const capRead = vi.hoisted(() => ({ next: null as StoreDebtCap | null, pending: false }));
vi.mock("@/components/admin/counter/till-customers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/admin/counter/till-customers")>()),
  fetchStoreDebtCap: () => (capRead.pending ? new Promise<StoreDebtCap | null>(() => {}) : Promise.resolve(capRead.next)),
}));

import { DebtCustomerBox } from "@/components/admin/counter/DebtCustomerBox";

afterEach(() => {
  cleanup();
  capRead.pending = false;
});

const customer: TillCustomer = {
  customer_id: "00000000-0000-4000-8000-000000918c01", name: "Aysel", phone: "+994501234567", own_limit: null,
  effective_limit: 500, debt_total: 0, paid_total: 0, balance: 0, owed_since: null, overdue: false, last_sale_at: null,
};
const box = (props: { debtAmount: number; overridesLimits: boolean }) =>
  render(React.createElement(DebtCustomerBox, { customer, onCustomerChange: () => {}, ...props }));

describe("the till's debt cap line (#918)", () => {
  it("tells a seller the cap could not be checked, and the sale may wait", async () => {
    capRead.next = null;
    box({ debtAmount: 40, overridesLimits: false });
    expect(await screen.findByText("Admin.Counter.debtCapUnknown")).toBeTruthy();
    expect(screen.queryByText("Admin.Counter.debtCapWarn")).toBeNull();
  });

  it("tells the owner the cap could not be checked", async () => {
    capRead.next = null;
    box({ debtAmount: 40, overridesLimits: true });
    expect(await screen.findByText("Admin.Counter.debtCapUnknownOwner")).toBeTruthy();
  });

  it("says nothing while the cap is still being read", async () => {
    capRead.pending = true;
    box({ debtAmount: 40, overridesLimits: false });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText("Admin.Counter.debtCapUnknown")).toBeNull();
    expect(screen.queryByText("Admin.Counter.debtCapWarn")).toBeNull();
  });

  it("says nothing about the cap when it was read and the sale stays under it", async () => {
    capRead.next = { open_debt: 100, cap_enabled: true, cap_amount: 1000 };
    box({ debtAmount: 40, overridesLimits: false });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText("Admin.Counter.debtCapUnknown")).toBeNull();
    expect(screen.queryByText("Admin.Counter.debtCapWarn")).toBeNull();
  });

  it("warns as before when the read cap is passed", async () => {
    capRead.next = { open_debt: 980, cap_enabled: true, cap_amount: 1000 };
    box({ debtAmount: 40, overridesLimits: false });
    expect(await screen.findByText("Admin.Counter.debtCapWarn")).toBeTruthy();
    expect(screen.queryByText("Admin.Counter.debtCapUnknown")).toBeNull();
  });
});
