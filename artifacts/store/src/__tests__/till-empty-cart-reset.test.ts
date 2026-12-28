// @vitest-environment jsdom
// gh-830: a sale discount and the cash given must not pass to the next customer when the receipt is emptied.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, within } from "@testing-library/react";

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
import { json, lineOf, scan, tillApi } from "./helpers/till-cart";

beforeEach(() => {
  mocks.adminFetch.mockImplementation(tillApi(() => false, () => json({}, 500)));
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
});
