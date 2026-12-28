// @vitest-environment jsdom
// gh-830, gh-834: nothing typed or confirmed for one sale passes to the next customer when the receipt is emptied.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, waitFor, cleanup, within } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ adminFetch: vi.fn(), role: "staff" as "staff" | "admin" }));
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
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor(mocks.role) }; });
vi.mock("@/lib/i18n/context", async () => {
  const az = (await import("@/lib/i18n/messages/az")).default as unknown as Record<string, unknown>;
  const t = (key: string) =>
    String(key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], az) ?? key);
  return { useI18n: () => ({ t, locale: "az" }) };
});
import CounterPage from "@/pages/admin/CounterPage";
import { complete, discount, json, lineOf, scan, stock, tillApi } from "./helpers/till-cart";

const customer = { customer_id: "c1", name: "Aygün", phone: "+994500000000", balance: 0, effective_limit: 100, overdue: false };
stock.rezerv = { ...stock.vaza, variant_id: "v9", sku: "rezerv", title: "Güldan", on_hand: 1, available: 0, reserved_quantity: 1,
  reservations: [{ variant_id: "v9", reservation_number: "R1", customer_name: "Rəna", quantity: 1 }] };

beforeEach(() => {
  mocks.role = "staff";
  const api = tillApi(() => true, () => json({}, 500));
  mocks.adminFetch.mockImplementation(async (url: string, init?: { method?: string; body?: string }) =>
    url.includes("/counter/customers") ? json({ items: [customer] }) : api(url, init));
});
afterEach(cleanup);

const sale = () => screen.getByLabelText<HTMLInputElement>("Endirim (AZN)");
const cash = () => screen.getByLabelText<HTMLInputElement>(/Təqdim edilən məbləğ/);
const remove = (title: string) => fireEvent.click(within(lineOf(title)).getByRole("button", { name: "Sil" }));

describe("removing lines from the receipt", () => {
  it("keeps the sale discount and the cash while a line stays, and clears both with the last one", async () => {
    render(React.createElement(CounterPage));
    await scan("vaza");
    await scan("sam");
    fireEvent.change(sale(), { target: { value: "7" } });
    fireEvent.change(cash(), { target: { value: "200" } });
    remove("Şam");
    expect(sale().value).toBe("7");
    expect(cash().value).toBe("200");
    remove("Vaza");
    expect(sale().value).toBe("");
    expect(cash().value).toBe("");
  });

  it("forgets the payment method and the debt customer", async () => {
    render(React.createElement(CounterPage));
    await scan("sam");
    fireEvent.click(screen.getByRole("radio", { name: "Borc" }));
    fireEvent.change(screen.getByLabelText("Ad və ya telefon"), { target: { value: "Ay" } });
    fireEvent.click(await screen.findByRole("button", { name: /Aygün/ }));
    remove("Şam");
    await scan("sam");
    expect(screen.getByRole("radio", { name: "Nağd" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Borc" }));
    expect(screen.queryByText(/Aygün/)).toBeNull();
  });

  it("asks again before taking reserved units", async () => {
    render(React.createElement(CounterPage));
    await scan("rezerv");
    const confirm = () => screen.getByRole<HTMLInputElement>("checkbox", { name: "Rezervdəki malın satışını təsdiqləyirəm" });
    fireEvent.click(confirm());
    expect(confirm().checked).toBe(true);
    remove("Güldan");
    await scan("rezerv");
    expect(confirm().checked).toBe(false);
  });

  it("forgets the reason of a free sale", async () => {
    mocks.role = "admin";
    render(React.createElement(CounterPage));
    const openConfirm = async () => {
      await scan("sam");
      discount("Şam", "100");
      await waitFor(() => expect(complete().disabled).toBe(false));
      fireEvent.click(complete());
      return (await screen.findByRole("dialog")).querySelector("textarea")!;
    };
    const first = await openConfirm();
    fireEvent.change(first, { target: { value: "hədiyyə" } });
    fireEvent.keyDown(first, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    remove("Şam");
    expect((await openConfirm()).value).toBe("");
  });
});
