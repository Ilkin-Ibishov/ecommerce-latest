// Pul v2 (docs/design-notes/pul-v2.md): "Sizdən gözləyir" shows only broken rules, most urgent first, at most three,
// and "Bu ay" compares with the same days of last month.
import { describe, it, expect } from "vitest";
import { buildAttention, ATTENTION_MAX } from "@/components/admin/money/attention";
import { EMPTY_PLACES, type MoneyPlaces } from "@/components/admin/money/money-places";
import { sameDaysLastMonth } from "@/components/admin/money/money-api";
import type { TillCustomer } from "@/components/admin/counter/till-customers";
import type { CashBoxState } from "@/components/admin/cash/cash-api";
import type { BankState } from "@/components/admin/money/money-api";

const t = (key: string) => key;
const NOW = Date.parse("2026-12-24T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString();
const customer = (over: Partial<TillCustomer>): TillCustomer => ({
  customer_id: "c-1", name: "Aysel", phone: "", own_limit: null, effective_limit: 100, debt_total: 0, paid_total: 0,
  balance: 0, owed_since: null, overdue: false, last_sale_at: null, ...over,
});
const box = (since: string): CashBoxState => ({ started: true, role: "admin", since, expected: 50 });
const bank = (last: string): BankState => ({ started: true, commission_pct: 1, last_check_at: last });

describe("Sizdən gözləyir", () => {
  it("shows nothing on a quiet day", () => {
    const quiet: MoneyPlaces = {
      box: box(daysAgo(0)), bank: bank(daysAgo(2)),
      couriers: { items: [{ courier_id: "k-1", full_name: "Rauf", total: 20, orders: 1, oldest: daysAgo(1) }], complete: true },
      debts: { items: [customer({ balance: 80 })], open_debt: 80 },
    };
    expect(buildAttention(t, quiet, { now: NOW })).toEqual([]);
  });

  it("lists the till, a courier and a debt over its limit, in that order, with the step that fixes each", () => {
    const places: MoneyPlaces = {
      box: box(daysAgo(3)), bank: bank(daysAgo(1)),
      couriers: { items: [{ courier_id: "k-1", full_name: "Rauf", total: 45, orders: 2, oldest: daysAgo(4) }], complete: true },
      debts: { items: [customer({ balance: 130, owed_since: daysAgo(8) })], open_debt: 130 },
    };
    const items = buildAttention(t, places, { now: NOW });
    expect(items.map((i) => i.key)).toEqual(["till", "courier-k-1", "debt-c-1"]);
    expect(items.map((i) => i.href)).toEqual(["/admin/cash", "/admin/cash/courier?courier=k-1", "/admin/counter/customers/c-1"]);
    expect(items[2].tone).toBe("danger");
  });

  it("keeps at most three cards, so the bank and missing costs wait when the first three are broken", () => {
    const places: MoneyPlaces = {
      box: box(daysAgo(2)), bank: bank(daysAgo(10)),
      couriers: { items: [
        { courier_id: "k-1", full_name: "Rauf", total: 45, orders: 2, oldest: daysAgo(3) },
        { courier_id: "k-2", full_name: "Elçin", total: 10, orders: 1, oldest: daysAgo(2) },
      ], complete: true },
      debts: null,
    };
    const items = buildAttention(t, places, { now: NOW, linesWithoutCost: 4 });
    expect(items).toHaveLength(ATTENTION_MAX);
    expect(items.map((i) => i.key)).toEqual(["till", "courier-k-1", "courier-k-2"]);
  });

  it("flags a bank left unchecked a week and lines sold without a cost", () => {
    const items = buildAttention(t, { ...EMPTY_PLACES, bank: bank(daysAgo(7)) }, { now: NOW, linesWithoutCost: 3 });
    expect(items.map((i) => [i.key, i.href])).toEqual([["bank", "/admin/money#bank"], ["cost", "/admin/margins"]]);
  });

  it("leaves out a part that did not load rather than guessing", () => {
    expect(buildAttention(t, EMPTY_PLACES, { now: NOW })).toEqual([]);
  });
});

describe("the same days of last month", () => {
  it("runs from the 1st to today's day, in Baku", () => {
    expect(sameDaysLastMonth(new Date("2026-12-24T12:00:00Z"))).toEqual({ from: "2026-11-01", to: "2026-11-24" });
    // 21:30 UTC on 31 Dec is already 1 Jan in Baku.
    expect(sameDaysLastMonth(new Date("2026-12-31T21:30:00Z"))).toEqual({ from: "2026-12-01", to: "2026-12-01" });
  });
  it("stops at the end of a shorter month and crosses the year", () => {
    expect(sameDaysLastMonth(new Date("2027-03-31T08:00:00Z"))).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(sameDaysLastMonth(new Date("2027-01-15T08:00:00Z"))).toEqual({ from: "2026-12-01", to: "2026-12-15" });
  });
});
