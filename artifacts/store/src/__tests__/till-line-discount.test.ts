// @vitest-environment jsdom
// A discount on one cart line at the till, on the real page with the Azerbaijani texts: what the seller sees at once,
// what is sent, and when Complete waits. The amounts come from the shared pricing module.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup, within } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ adminFetch: vi.fn(), isAdmin: false, zeroAllowed: false }));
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
import { complete, discount, field, json, lineOf, lines, scan, setQuantity, tillApi } from "./helpers/till-cart";

let sent: { lines: Record<string, unknown>[]; displayed_total: number; owner_discount: number }[] = [];
let answer: () => Response;

beforeEach(() => {
  mocks.isAdmin = false;
  mocks.zeroAllowed = false;
  sent = [];
  answer = () => json({ id: "s1", sale_number: 7, status: "posted", total_amount: sent[0].displayed_total, approval_reasons: [] }, 201);
  mocks.adminFetch.mockImplementation(tillApi(() => mocks.zeroAllowed, (body) => { sent.push(JSON.parse(body)); return answer(); }));
});
afterEach(cleanup);

const pay = async () => {
  fireEvent.click(complete());
  const dialog = await screen.findByRole("dialog");
  const tendered = dialog.querySelector<HTMLInputElement>("#tendered-amount-modal");
  if (tendered) fireEvent.change(tendered, { target: { value: "500" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Təsdiqlə və Satışı Tamamla" }));
  await waitFor(() => expect(sent).toHaveLength(1));
};

describe("a discount on a cart line", () => {
  it("AC-1, AC-7: a percent shows at once and follows the quantity when the item is scanned again", async () => {
    render(React.createElement(CounterPage));
    await scan("sam");
    setQuantity("Şam", 3);
    discount("Şam", "10");
    expect(lineOf("Şam").textContent).toContain("Endirim 10% · −3.00 AZN");
    expect(within(lineOf("Şam")).getByText("27.00")).toBeTruthy();
    await scan("sam");
    expect(lines()).toHaveLength(1);
    expect(lineOf("Şam").textContent).toContain("Endirim 10% · −4.00 AZN");
    expect(within(lineOf("Şam")).getByText("36.00")).toBeTruthy();
  });

  it("AC-2: AZN is taken off the whole line once", async () => {
    render(React.createElement(CounterPage));
    await scan("sam");
    setQuantity("Şam", 3);
    discount("Şam", "10", "AZN");
    expect(lineOf("Şam").textContent).toContain("Endirim · −10.00 AZN");
    expect(within(lineOf("Şam")).getByText("20.00")).toBeTruthy();
  });

  it("AC-3: sends what was typed on that line only, with the total the seller saw", async () => {
    render(React.createElement(CounterPage));
    await scan("vaza");
    await scan("sam");
    setQuantity("Şam", 3);
    discount("Şam", "10,0");
    fireEvent.change(screen.getByLabelText("Endirim (AZN)"), { target: { value: "7" } });
    await pay();
    expect(sent[0]).toMatchObject({ displayed_total: 120, owner_discount: 7, payments: [{ method: "cash", amount: 120 }] });
    expect(sent[0].lines[0]).toEqual({ variant_id: "v1", quantity: 1, charged_unit_price: 100, bundle_id: null });
    expect(sent[0].lines[1]).toEqual({ variant_id: "v2", quantity: 3, charged_unit_price: 10, bundle_id: null, discount_type: "percent", discount_value: 10 });
  });

  it("AC-8: an AZN discount larger than its line says so and holds Complete until it is fixed", async () => {
    render(React.createElement(CounterPage));
    await scan("sam");
    setQuantity("Şam", 3);
    discount("Şam", "25", "AZN");
    fireEvent.change(screen.getByLabelText(/Təqdim edilən məbləğ/), { target: { value: "50" } });
    expect(complete().disabled).toBe(false);
    setQuantity("Şam", 2);
    expect(lineOf("Şam").textContent).toContain("Endirim sətrin məbləğindən (20.00 AZN) çoxdur. Azaldın və ya silin.");
    expect(field("Şam").value).toBe("25");
    expect(complete().disabled).toBe(true);
    expect(screen.queryByText(/0.00 AZN \(pulsuz\)/)).toBeNull();
    fireEvent.change(field("Şam"), { target: { value: "5" } });
    fireEvent.blur(field("Şam"));
    expect(within(lineOf("Şam")).getByText("15.00")).toBeTruthy();
    expect(complete().disabled).toBe(false);
  });

  it("AC-9: 100% is a 0.00 line: a seller is blocked, the owner needs the setting", async () => {
    render(React.createElement(CounterPage));
    await scan("vaza");
    await scan("sam");
    discount("Şam", "100");
    expect(complete().disabled).toBe(true);
    cleanup();
    mocks.isAdmin = true;
    render(React.createElement(CounterPage));
    await scan("vaza");
    await scan("sam");
    discount("Şam", "100");
    expect(complete().disabled).toBe(true);
    cleanup();
    mocks.zeroAllowed = true;
    render(React.createElement(CounterPage));
    await scan("vaza");
    await scan("sam");
    discount("Şam", "100");
    await waitFor(() => expect(complete().disabled).toBe(false));
  });

  it("AC-10: a gift box has no discount control", async () => {
    render(React.createElement(CounterPage));
    await scan("qutu");
    await scan("sam");
    expect(within(lineOf("Yeni il qutusu")).queryByRole("button", { name: "Endirim" })).toBeNull();
    expect(within(lines()[1]).getByRole("button", { name: "Endirim" })).toBeTruthy();
  });

  it("AC-14: a discount added after a split was typed holds Complete until the parts fit", async () => {
    render(React.createElement(CounterPage));
    await scan("sam");
    setQuantity("Şam", 3);
    fireEvent.click(screen.getByRole("radio", { name: "Bölünmüş" }));
    fireEvent.change(screen.getByLabelText(/^Nağd/), { target: { value: "20" } });
    fireEvent.change(screen.getByLabelText(/^Kart(?!d)/), { target: { value: "10" } });
    expect(complete().disabled).toBe(false);
    discount("Şam", "10");
    expect(complete().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^Kart(?!d)/), { target: { value: "7" } });
    expect(complete().disabled).toBe(false);
  });

  it("AC-15: a withdrawn sale comes back with its line discount", async () => {
    answer = () => json({ id: "s2", sale_number: 8, status: "needs_owner", needs_owner_reason: "approval", total_amount: 22.5, approval_reasons: ["discount_limit"] }, 201);
    render(React.createElement(CounterPage));
    await scan("sam");
    setQuantity("Şam", 3);
    discount("Şam", "25");
    await pay();
    await waitFor(() => expect(lines()).toHaveLength(0));
    fireEvent.click(await screen.findByRole("button", { name: "Geri çək", hidden: true }));
    await waitFor(() => expect(lines()).toHaveLength(1));
    expect(lineOf("Şam").textContent).toContain("Endirim 25% · −7.50 AZN");
  });
});
