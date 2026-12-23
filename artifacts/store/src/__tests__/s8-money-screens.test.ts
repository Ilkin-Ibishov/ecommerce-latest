// @vitest-environment jsdom
// S8 money page screens (docs/archive/design-notes/s8-money-page.md): the expense form's rules for owner and seller, the card
// days' payout guard, Baku days, and the error codes the money routes answer.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ adminJson: vi.fn() }));

vi.mock("@/lib/admin-fetch", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin-fetch")>("@/lib/admin-fetch");
  return { ...actual, adminJson: mocks.adminJson };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");

import { AdminApiError } from "@/lib/admin-fetch";
import { cashErrorKey } from "@/components/admin/cash/cash-api";
import { ExpenseForm } from "@/components/admin/money/ExpenseForm";
import { BankCardDays } from "@/components/admin/money/BankCardDays";
import { MoneySummaryCard } from "@/components/admin/money/MoneySummaryCard";
import { MoneyInByDay } from "@/components/admin/money/MoneyInByDay";
import { ExpenseList } from "@/components/admin/money/ExpenseList";
import { bakuToday, lastDays, monthSoFar, type CardDay, type MoneySummary } from "@/components/admin/money/money-api";

const people = [{ id: "u-1", full_name: "Seller", role: "staff" }];
// A required field's label ends with a "*" that screen readers skip.
const lab = (key: string) => new RegExp(`^${key.replace(/\./g, "\\.")}\\*?$`);

// Braces: a function returned from beforeEach runs as its teardown, and mockReset returns the mock itself.
beforeEach(() => { mocks.adminJson.mockReset(); });
afterEach(cleanup);

describe("Baku days", () => {
  it("takes the day in Asia/Baku, four hours ahead of UTC", () => {
    expect(bakuToday(new Date("2026-12-14T20:30:00Z"))).toBe("2026-12-15");
    expect(bakuToday(new Date("2026-12-14T19:59:00Z"))).toBe("2026-12-14");
    expect(monthSoFar(new Date("2026-12-14T10:00:00Z"))).toEqual({ from: "2026-12-01", to: "2026-12-14" });
    expect(lastDays(1, new Date("2026-12-14T10:00:00Z"))).toEqual({ from: "2026-12-14", to: "2026-12-14" });
    expect(lastDays(7, new Date("2026-03-02T10:00:00Z"))).toEqual({ from: "2026-02-24", to: "2026-03-02" });
  });
});

describe("money in by day", () => {
  it("lists each day with a column only for the ways that took money, kartdan karta included", () => {
    render(React.createElement(MoneyInByDay, { days: [
      { day: "2026-12-14", by_method: { cash: 20, card_to_card: 50 } },
      { day: "2026-12-13", by_method: { cash: 5 } },
    ] }));
    expect(screen.getByText("Admin.Money.inCardToCard")).toBeTruthy();
    expect(screen.queryByText("Admin.Money.inCard")).toBeNull();
    expect(screen.getAllByRole("row")).toHaveLength(3);
  });
});

describe("the money routes' errors", () => {
  it("explains each S8 code", () => {
    expect(cashErrorKey(new AdminApiError("x", 403, { code: "ST170" }))).toBe("Admin.Money.errNotAllowed");
    expect(cashErrorKey(new AdminApiError("x", 409, { code: "ST175" }))).toBe("Admin.Money.errPayout");
  });
});

describe("the expense form", () => {
  it("lets a seller record only a cash expense for today, naming who paid it", async () => {
    mocks.adminJson.mockResolvedValue({ id: "e-1" });
    const onSaved = vi.fn();
    render(React.createElement(ExpenseForm, { people, owner: false, onSaved }));
    expect(screen.queryByLabelText(lab("Admin.Money.paidFromLabel"))).toBeNull();
    expect(screen.queryByLabelText(lab("Admin.Money.spentOnLabel"))).toBeNull();
    const button = () => screen.getByRole("button", { name: "Admin.Money.saveExpense" }) as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText(lab("Admin.Money.categoryLabel")), { target: { value: "transport" } });
    fireEvent.change(screen.getByLabelText(lab("Admin.Cash.amountLabel")), { target: { value: "12.50" } });
    fireEvent.change(screen.getByLabelText(lab("Admin.Money.noteLabel")), { target: { value: "taxi" } });
    expect(button().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(lab("Admin.Money.paidByLabel")), { target: { value: "u-1" } });
    fireEvent.click(button());
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const body = JSON.parse(mocks.adminJson.mock.calls[0][1].body);
    expect(body).toMatchObject({ category: "transport", amount: 12.5, paid_from: "cash", spent_on: bakuToday(),
      note: "taxi", person_id: "u-1" });
    expect(typeof body.client_key).toBe("string");
  });
  it("lets the owner pay from the bank with no person, and refuses a day after today", () => {
    render(React.createElement(ExpenseForm, { people, owner: true, onSaved: vi.fn() }));
    fireEvent.change(screen.getByLabelText(lab("Admin.Money.categoryLabel")), { target: { value: "rent" } });
    fireEvent.change(screen.getByLabelText(lab("Admin.Cash.amountLabel")), { target: { value: "500" } });
    fireEvent.change(screen.getByLabelText(lab("Admin.Money.noteLabel")), { target: { value: "December" } });
    fireEvent.change(screen.getByLabelText(lab("Admin.Money.paidFromLabel")), { target: { value: "bank" } });
    expect(screen.queryByLabelText(lab("Admin.Money.paidByLabel"))).toBeNull();
    const button = () => screen.getByRole("button", { name: "Admin.Money.saveExpense" }) as HTMLButtonElement;
    expect(button().disabled).toBe(false);
    fireEvent.change(screen.getByLabelText(lab("Admin.Money.spentOnLabel")), { target: { value: "2999-01-01" } });
    expect(button().disabled).toBe(true);
  });
});

describe("the expense reasons (#613)", () => {
  it("offers the owner's 10 reasons in order on the money page too, without the retired packaging", () => {
    render(React.createElement(ExpenseForm, { people, owner: true, onSaved: vi.fn() }));
    const options = Array.from((screen.getByLabelText(lab("Admin.Money.categoryLabel")) as HTMLSelectElement).options).slice(1);
    expect(options.map((o) => o.value)).toEqual(["rent", "utilities", "office", "salary", "salary_advance", "courier",
      "transport", "marketing", "tax", "other"]);
  });
  it("still names an old packaging expense and a new one in the list and the summary", () => {
    render(React.createElement(ExpenseList, { onChanged: vi.fn(), rows: [
      { id: "e-1", category: "packaging", amount: 3, paid_from: "cash", spent_on: "2026-12-20", note: "old", reversed: false },
      { id: "e-2", category: "salary_advance", amount: 50, paid_from: "cash", spent_on: "2026-12-23", note: "new", reversed: false },
    ] }));
    expect(screen.getByText("Admin.Money.catPackaging")).toBeTruthy();
    expect(screen.getByText("Admin.Money.catSalaryAdvance")).toBeTruthy();
    cleanup();
    const summary = {
      till: { revenue: 0 }, online: { goods: 0, delivery_fees: 0 }, revenue: 0, cogs: 0, gross_profit: 0,
      expenses: { packaging: 3, courier: 15 }, commission_actual: 0, commission_estimated: 0, net_profit: -18,
      lines_without_cost: 0, money_in: {}, money_in_by_day: [],
    } as unknown as MoneySummary;
    render(React.createElement(MoneySummaryCard, { summary }));
    expect(screen.getByText("Admin.Money.catPackaging")).toBeTruthy();
    expect(screen.getByText("Admin.Money.catCourier")).toBeTruthy();
  });
});

describe("card days", () => {
  const days: CardDay[] = [
    { day: "2026-12-14", card_total: 130, received_card: 30, remaining: 100, paid: false, estimated_commission: 1.5,
      by_source: { till: 120, pickup: 10 } },
    { day: "2026-12-13", card_total: 40, received_card: 40, remaining: 0, paid: true, estimated_commission: null,
      by_source: { courier: 40 } },
  ];
  it("shows where a day's card money came from, and what of a received day is still to come", () => {
    render(React.createElement(BankCardDays, { days, onSaved: vi.fn() }));
    expect(screen.getByText("Admin.Money.source_pickup")).toBeTruthy();
    expect(screen.getByText("Admin.Money.source_courier")).toBeTruthy();
    expect(screen.getByText("Admin.Money.dayStillToCome")).toBeTruthy();
  });
  it("takes a received amount up to the ticked days' card total, and sends the days", async () => {
    mocks.adminJson.mockResolvedValue({ id: "p-1" });
    const onSaved = vi.fn();
    render(React.createElement(BankCardDays, { days, onSaved }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    fireEvent.click(screen.getByRole("checkbox"));
    const button = () => screen.getByRole("button", { name: "Admin.Money.savePayout" }) as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText(lab("Admin.Money.receivedLabel")), { target: { value: "100.01" } });
    expect(button().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(lab("Admin.Money.receivedLabel")), { target: { value: "98.50" } });
    fireEvent.click(button());
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(JSON.parse(mocks.adminJson.mock.calls[0][1].body)).toMatchObject({ days: ["2026-12-14"], received_amount: 98.5 });
  });
});

describe("the profit block", () => {
  it("shows net profit and warns about lines without a kept cost", () => {
    const summary = {
      till: { revenue: 170 }, online: { goods: 0, delivery_fees: 0 }, revenue: 170, cogs: 85, gross_profit: 85,
      expenses: { rent: 48 }, commission_actual: 0, commission_estimated: 2, net_profit: 35, lines_without_cost: 2,
      money_in: { card: 100 }, money_in_by_day: [],
    } as unknown as MoneySummary;
    render(React.createElement(MoneySummaryCard, { summary }));
    expect(screen.getByText("Admin.Money.netProfit")).toBeTruthy();
    expect(screen.getByText("Admin.Money.linesWithoutCost")).toBeTruthy();
    expect(screen.queryByText("Admin.Money.moneyBackTitle")).toBeNull();
  });

  it("takes returns off revenue and lists the money given back by method", () => {
    const summary = {
      till: { revenue: 20 }, online: { goods: 0, delivery_fees: 0 }, revenue: 0, cogs: 5, gross_profit: -5,
      expenses: {}, commission_actual: 0, commission_estimated: 0, net_profit: -5, lines_without_cost: 0,
      money_in: { card: 10 }, money_in_by_day: [],
      returns: { returns: 2, goods: 20, delivery_fees: 0, cogs_back: 5 }, refunds: { card: 10, debt: 4 },
    } as unknown as MoneySummary;
    render(React.createElement(MoneySummaryCard, { summary }));
    expect(screen.getByText("Admin.Money.returnedGoods")).toBeTruthy();
    expect(screen.queryByText("Admin.Money.returnedFees")).toBeNull();
    expect(screen.getByText("Admin.Money.moneyBackTitle")).toBeTruthy();
    expect(screen.getByText("Admin.Money.refundDebt")).toBeTruthy();
  });
});
