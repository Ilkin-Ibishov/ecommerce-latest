// @vitest-environment jsdom
// TILL-1 (#871) AC 11 on the real page with the Azerbaijani texts: a removed line can be put back, with what an emptied
// receipt forgot and without undoing what the seller changed since.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, within } from "@testing-library/react";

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
import { discount, json, lineOf, lines, scan, setQuantity, tillApi } from "./helpers/till-cart";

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
const start = () => render(React.createElement(CounterPage));

describe("AC-11: putting a removed line back", () => {
  it("brings back the line in its place, with its discount and both amounts of an emptied receipt", async () => {
    start();
    await scan("vaza");
    discount("Vaza", "10");
    type(sale(), "5");
    type(cash(), "200");
    remove("Vaza");
    expect([lines().length, sale().value, cash().value]).toEqual([0, "", ""]);
    expect(screen.getByRole("button", { name: "Geri qaytar" }).previousElementSibling?.textContent).toBe("Vaza silindi");
    putBack();
    expect(lineOf("Vaza").textContent).toContain("Endirim 10% · −10.00 AZN");
    expect([sale().value, cash().value]).toEqual(["5", "200"]);
    expect(screen.queryByRole("button", { name: "Geri qaytar" })).toBeNull();
    await scan("sam");
    remove("Vaza");
    putBack();
    expect(lines().map((l) => l.textContent!.includes("Vaza"))).toEqual([true, false]);
  });

  it("leaves alone what the seller changed while other lines were on the receipt", async () => {
    start();
    await scan("vaza");
    await scan("sam");
    type(sale(), "5");
    type(cash(), "200");
    remove("Şam");
    type(sale(), "");
    type(cash(), "");
    putBack();
    expect([lines().length, sale().value, cash().value]).toEqual([2, "", ""]);
    expect(panel().textContent).toContain("110.00 AZN");
  });

  it("brings back the payment method an emptied receipt forgot", async () => {
    start();
    await scan("sam");
    fireEvent.click(screen.getByRole("radio", { name: "Borc" }));
    remove("Şam");
    expect(screen.getByRole("radio", { name: "Nağd" }).getAttribute("aria-checked")).toBe("true");
    putBack();
    expect(screen.getByRole("radio", { name: "Borc" }).getAttribute("aria-checked")).toBe("true");
  });

  it("a double click takes off one line, not the next one too", async () => {
    start();
    await scan("vaza");
    await scan("sam");
    fireEvent.click(within(lineOf("Vaza")).getByRole("button", { name: "Sil" }), { detail: 1 });
    fireEvent.click(within(lineOf("Şam")).getByRole("button", { name: "Sil" }), { detail: 2 });
    expect(lines().length).toBe(1);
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
