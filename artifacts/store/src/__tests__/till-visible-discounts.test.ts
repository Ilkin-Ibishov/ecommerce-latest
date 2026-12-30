// @vitest-environment jsdom
// TILL-1 (#871) AC 6-11 on the real page with the Azerbaijani texts: a discount is seen wherever the money is, a refused one
// says why, the seller hears about the limit before payment, and a removed line can be put back.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup, within } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ adminFetch: vi.fn(), isAdmin: false, settings: {} as object }));
vi.mock("@/lib/admin-fetch", async () => {
  const { adminJsonOver } = await import("./helpers/http");
  return { adminFetch: mocks.adminFetch, adminJson: adminJsonOver(mocks.adminFetch), AdminApiError: class extends Error {} };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/api-client", () => ({ apiFetch: vi.fn(async () => new Response("{}", { status: 500 })), ApiError: class extends Error {} }));
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin/counter", vi.fn()],
  useSearch: () => "",
}));
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor(mocks.isAdmin ? "admin" : "staff") }; });
vi.mock("@/lib/i18n/context", async () => {
  const az = (await import("@/lib/i18n/messages/az")).default as unknown as Record<string, unknown>;
  const t = (key: string) =>
    String(key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], az) ?? key);
  return { useI18n: () => ({ t, locale: "az" }) };
});
import CounterPage from "@/pages/admin/CounterPage";
import { discountLimitPassed, lineDiscountTotal } from "@/components/admin/counter/till-discounts";
import { priceCounterSale } from "@workspace/counter-pricing";
import { complete, discount, field, json, lineOf, lines, open, scan, setQuantity, tillApi } from "./helpers/till-cart";

beforeEach(() => {
  mocks.isAdmin = false;
  mocks.settings = { allow_zero_price_sale: false, discount_limit_pct: 10 };
  const api = tillApi(() => false, () => json({}, 500));
  mocks.adminFetch.mockImplementation(async (url: string, init?: { method?: string; body?: string }) =>
    url.includes("/counter/settings") ? json(mocks.settings) : api(url, init));
});
afterEach(cleanup);

const panel = () => screen.getByRole("region", { name: "Ödəniş" });
const sale = () => within(panel()).getByLabelText<HTMLInputElement>(/ndirim \(AZN\)/);
const cash = () => screen.getByLabelText<HTMLInputElement>(/Təqdim edilən məbləğ/);
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const remove = (title: string) => fireEvent.click(within(lineOf(title)).getByRole("button", { name: "Sil" }));
const putBack = () => fireEvent.click(screen.getByRole("button", { name: "Geri qaytar" }));
const limitWarning = () => within(panel()).queryByText(/limitinizi keçir/);
const start = () => render(React.createElement(CounterPage));

describe("where a discount is seen", () => {
  it("AC-6: a percent and AZN say the same amount on the line, in the panel and in the confirm window", async () => {
    start();
    await scan("vaza");
    await scan("sam");
    expect(within(panel()).queryByText("Məhsul endirimləri")).toBeNull();
    discount("Vaza", "10");
    discount("Şam", "2.5", "AZN");
    type(sale(), "7");
    expect(lineOf("Vaza").textContent).toContain("Endirim 10% · −10.00 AZN");
    expect(lineOf("Şam").textContent).toContain("Endirim · −2.50 AZN");
    expect(panel().textContent).toContain("Məhsul endirimləri−12.50 AZN");
    expect(within(panel()).getByLabelText("Ümumi endirim (AZN)")).toBe(sale());
    fireEvent.click(complete());
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Məhsul endirimləri−12.50 AZN");
    expect(dialog.textContent).toContain("Ümumi endirim−7.00 AZN");
    expect(dialog.textContent).toContain("90.50");
  });

  it("a line keeps its own amount under a sale discount, and a lower price is not called a discount", async () => {
    start();
    await scan("vaza");
    type(sale(), "7");
    expect(within(lineOf("Vaza")).getByText("100.00")).toBeTruthy();
    type(sale(), "");
    const price = within(lineOf("Vaza")).getByLabelText("Vahid qiyməti");
    type(price, "95");
    fireEvent.blur(price);
    fireEvent.click(complete());
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).not.toContain("endirim");
    expect(dialog.textContent).toContain("95.00");
  });

  it("AC-7: an amount left larger than its line holds Complete and says why above it; a refused number keeps the last one", async () => {
    start();
    await scan("sam");
    setQuantity("Şam", 3);
    discount("Şam", "25", "AZN");
    setQuantity("Şam", 2);
    expect(complete().disabled).toBe(true);
    expect(within(panel()).getByText("Bir məhsulun endirimi öz məbləğindən çoxdur. Çekdə düzəldin.")).toBeTruthy();
    type(field("Şam"), "5");
    fireEvent.blur(field("Şam"));
    expect(complete().disabled).toBe(false);
    open("Şam");
    type(field("Şam"), "abc");
    fireEvent.blur(field("Şam"));
    expect(lineOf("Şam").textContent).toContain("məbləğ daxil edin");
    expect(within(lineOf("Şam")).getByText("15.00")).toBeTruthy();
  });

  it("AC-8: a gift box says why it takes no discount, and the sale discount leaves it alone", async () => {
    start();
    await scan("qutu");
    await scan("sam");
    expect(within(lineOf("Yeni il qutusu")).getByText("Hədiyyə qutusuna əlavə endirim olmur.")).toBeTruthy();
    expect(within(panel()).queryByText("Bu endirim hədiyyə qutularına tətbiq olunmur.")).toBeNull();
    type(sale(), "50");
    expect(within(panel()).getByText("Bu endirim hədiyyə qutularına tətbiq olunmur.")).toBeTruthy();
    expect(panel().textContent).toContain("65.00 AZN");
  });

  it("AC-9: Enter right after the last digit takes the whole number", async () => {
    start();
    await scan("vaza");
    open("Vaza");
    type(field("Vaza"), "2");
    type(field("Vaza"), "20");
    fireEvent.keyDown(field("Vaza"), { key: "Enter" });
    expect(lineOf("Vaza").textContent).toContain("Endirim 20% · −20.00 AZN");
  });

  it("debt without a customer says so above Complete", async () => {
    start();
    await scan("sam");
    fireEvent.click(screen.getByRole("radio", { name: "Borc" }));
    expect(within(panel()).getByText("Borc üçün müştəri seçin.")).toBeTruthy();
  });
});

describe("AC-10: the seller's limit before payment", () => {
  it("warns a seller past it with the most allowed, and does not block the sale", async () => {
    start();
    await scan("vaza");
    discount("Vaza", "10");
    await waitFor(() => expect(mocks.adminFetch).toHaveBeenCalledWith(expect.stringContaining("/counter/settings")));
    expect(limitWarning()).toBeNull();
    type(sale(), "0.01");
    await waitFor(() => expect(limitWarning()?.textContent).toBe("Endirim 10% limitinizi keçir (ən çox 10.00 AZN). Satış təsdiq gözləyəcək."));
    expect(complete().disabled).toBe(false);
  });

  it("says nothing to someone without a limit, or when the settings could not be read", async () => {
    mocks.isAdmin = true;
    start();
    await scan("vaza");
    discount("Vaza", "50");
    expect(limitWarning()).toBeNull();
    cleanup();
    mocks.isAdmin = false;
    mocks.settings = {};
    start();
    await scan("vaza");
    discount("Vaza", "50");
    expect(limitWarning()).toBeNull();
  });

  it("counts what the database counts: lower prices, line discounts and the sale discount, never a higher price", () => {
    const line = (over: object) => ({ quantity: 1, unit_price: 100, list_price: 100, ...over });
    const of = (rows: ReturnType<typeof line>[], owner: number, percent?: number) => {
      const priced = priceCounterSale(rows.map((l, i) => ({ line_no: i + 1, variant_id: `v${i}`, quantity: l.quantity, charged_unit_price: l.unit_price,
        discount: i === 0 && percent ? { type: "percent" as const, value: percent } : null })), [], owner);
      return [discountLimitPassed(rows, priced, 10), lineDiscountTotal(priced)];
    };
    expect(of([line({ unit_price: 90 })], 0)).toEqual([null, 0]);
    expect(of([line({ unit_price: 89.99 })], 0)).toEqual([10, 0]);
    // 20 AZN above the list on one product does not pay for 20.01 AZN off the other: the limit is 10% of 200.
    expect(of([line({}), line({ unit_price: 120 })], 20.01)).toEqual([20, 0]);
    expect(of([line({ quantity: 3 })], 5, 10)).toEqual([30, 30]);
    expect(discountLimitPassed([line({ unit_price: 1 })], { lines: [], owner_discount: 0 }, null)).toBeNull();
  });
});

describe("AC-11: putting a removed line back", () => {
  it("brings back the line in its place, with its discount and both amounts of an emptied receipt", async () => {
    start();
    await scan("vaza");
    discount("Vaza", "10");
    type(sale(), "5");
    type(cash(), "200");
    remove("Vaza");
    expect([lines().length, sale().value, cash().value]).toEqual([0, "", ""]);
    expect(screen.getByText("Vaza silindi")).toBeTruthy();
    putBack();
    expect(lineOf("Vaza").textContent).toContain("Endirim 10% · −10.00 AZN");
    expect([sale().value, cash().value]).toEqual(["5", "200"]);
    expect(screen.queryByRole("button", { name: "Geri qaytar" })).toBeNull();
    await scan("sam");
    remove("Vaza");
    putBack();
    expect(lines().map((l) => l.textContent!.includes("Vaza"))).toEqual([true, false]);
  });

  it("is offered only until the receipt changes", async () => {
    start();
    await scan("vaza");
    await scan("sam");
    remove("Vaza");
    setQuantity("Şam", 2);
    expect(screen.queryByRole("button", { name: "Geri qaytar" })).toBeNull();
    remove("Şam");
    await scan("vaza");
    expect(screen.queryByRole("button", { name: "Geri qaytar" })).toBeNull();
  });
});

it("tints the product added last", async () => {
  start();
  await scan("vaza");
  await scan("sam");
  const tinted = () => lines().filter((l) => l.className.includes("bg-primary")).map((l) => l.dataset.variant);
  expect(tinted()).toEqual(["v2"]);
  await scan("vaza");
  expect(tinted()).toEqual(["v1"]);
});
