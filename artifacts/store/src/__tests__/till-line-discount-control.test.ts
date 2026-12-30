// @vitest-environment jsdom
// Typing a line discount at the till: refused numbers, choosing % or AZN before or after the number, and the focus,
// which has to go back to the scan box. What the discount does to the sale is in till-line-discount.test.ts.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { act, render, fireEvent, waitFor, screen, cleanup, within } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ adminFetch: vi.fn() }));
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
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor("staff") }; });
vi.mock("@/lib/i18n/context", async () => {
  const az = (await import("@/lib/i18n/messages/az")).default as unknown as Record<string, unknown>;
  const t = (key: string) =>
    String(key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], az) ?? key);
  return { useI18n: () => ({ t, locale: "az" }) };
});
import CounterPage from "@/pages/admin/CounterPage";
import { discount, field, json, lineOf, open, scan, setQuantity, tillApi, unit } from "./helpers/till-cart";

beforeEach(() => { mocks.adminFetch.mockImplementation(tillApi(() => false, () => json({}, 500))); });
afterEach(cleanup);

describe("typing a line discount", () => {
  it("an entry that is not a discount goes back to the last one and says why; empty or remove takes it off", async () => {
    render(React.createElement(CounterPage));
    await scan("sam");
    discount("Şam", "10");
    discount("Şam", "100.01");
    expect(lineOf("Şam").textContent).toContain("0.01 ilə 100 arasında, ən çox iki onluq ilə faiz daxil edin");
    expect(field("Şam").value).toBe("10");
    discount("Şam", "10.01", "AZN");
    expect(lineOf("Şam").textContent).toContain("0.01 ilə 10.00 arasında, ən çox iki onluq ilə məbləğ daxil edin");
    expect(within(lineOf("Şam")).getByText("9.00")).toBeTruthy();
    fireEvent.click(within(lineOf("Şam")).getByRole("button", { name: "Endirimi sil" }));
    expect(within(lineOf("Şam")).getByText("10.00")).toBeTruthy();
    discount("Şam", "10");
    discount("Şam", "");
    expect(within(lineOf("Şam")).getByText("10.00")).toBeTruthy();
    expect(within(lineOf("Şam")).getByRole("button", { name: "Endirim" })).toBeTruthy();
  });

  it("a number too large for AZN keeps AZN chosen, so the smaller number typed next is AZN", async () => {
    render(React.createElement(CounterPage));
    await scan("sam");
    setQuantity("Şam", 3);
    discount("Şam", "50", "AZN");
    expect(lineOf("Şam").textContent).toContain("0.01 ilə 30.00 arasında, ən çox iki onluq ilə məbləğ daxil edin");
    expect(unit("Şam")).toBe("AZN");
    expect(document.activeElement).toBe(field("Şam"));
    fireEvent.change(field("Şam"), { target: { value: "5" } });
    fireEvent.blur(field("Şam"));
    expect(lineOf("Şam").textContent).toContain("Endirim · −5.00 AZN");
    // Left with a refused number and nothing applied: the number goes, the unit stays with its message.
    fireEvent.click(within(lineOf("Şam")).getByRole("button", { name: "Endirimi sil" }));
    discount("Şam", "50", "AZN");
    fireEvent.blur(field("Şam"));
    expect([field("Şam").value, unit("Şam")]).toEqual(["", "AZN"]);
  });

  it("the unit may be chosen before the number, also over an applied discount", async () => {
    render(React.createElement(CounterPage));
    await scan("sam");
    setQuantity("Şam", 3);
    discount("Şam", "10");
    open("Şam");
    fireEvent.change(field("Şam"), { target: { value: "" } });
    fireEvent.click(within(lineOf("Şam")).getByRole("radio", { name: "AZN" }));
    expect([unit("Şam"), document.activeElement === field("Şam")]).toEqual(["AZN", true]);
    fireEvent.change(field("Şam"), { target: { value: "5" } });
    fireEvent.blur(field("Şam"));
    expect(lineOf("Şam").textContent).toContain("Endirim · −5.00 AZN");
    // A refused switch that is left alone goes back to the discount that is applied.
    discount("Şam", "150");
    expect([field("Şam").value, unit("Şam")]).toEqual(["5", "AZN"]);
  });

  it("gives the focus back to the scan box after Enter, a unit press and remove, so the next scan is not lost", async () => {
    render(React.createElement(CounterPage));
    await scan("sam");
    const scanBox = screen.getByRole("textbox", { name: "Barkod və ya məhsul adı" });
    const focused = () => waitFor(() => expect(document.activeElement).toBe(scanBox));
    const press = (el: HTMLElement) => { fireEvent.pointerDown(el); el.focus(); fireEvent.click(el); };
    open("Şam");
    expect(document.activeElement).toBe(field("Şam"));
    fireEvent.change(field("Şam"), { target: { value: "10" } });
    fireEvent.keyDown(field("Şam"), { key: "Enter" });
    await focused();
    expect(lineOf("Şam").textContent).toContain("Endirim 10% · −1.00 AZN");
    open("Şam"); // an applied discount is a chip; pressing it opens the number again
    fireEvent.change(field("Şam"), { target: { value: "2" } });
    press(within(lineOf("Şam")).getByRole("radio", { name: "AZN" }));
    await focused();
    expect(lineOf("Şam").textContent).toContain("Endirim · −2.00 AZN");
    open("Şam"); // an applied discount is a chip; pressing it opens the number again
    fireEvent.change(field("Şam"), { target: { value: "3" } });
    press(within(lineOf("Şam")).getByRole("radio", { name: "AZN" }));
    await focused();
    expect(lineOf("Şam").textContent).toContain("Endirim · −3.00 AZN");
    press(within(lineOf("Şam")).getByRole("button", { name: "Endirimi sil" }));
    await focused();
    expect(within(lineOf("Şam")).getByText("10.00")).toBeTruthy();
  });

  it("stays open after a quick tap, which ends before the scan box takes its focus back", async () => {
    render(React.createElement(CounterPage));
    await scan("sam");
    const scanBox = screen.getByRole("textbox", { name: "Barkod və ya məhsul adı" });
    await waitFor(() => expect(document.activeElement).toBe(scanBox));
    const opener = within(lineOf("Şam")).getByRole("button", { name: "Endirim" });
    opener.focus();
    fireEvent.click(opener);
    await act(() => new Promise((resolve) => { setTimeout(resolve, 20); }));
    expect(document.activeElement).toBe(field("Şam"));
  });
});
