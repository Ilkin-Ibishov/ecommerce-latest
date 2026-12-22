// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ adminFetch: vi.fn(), adminJson: vi.fn(), isAdmin: true }));
vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetch, adminJson: mocks.adminJson, AdminApiError: class extends Error {} }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin/counter/sales", vi.fn()],
  useSearch: () => "",
}));
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor(mocks.isAdmin ? "admin" : "staff") }; });
vi.mock("@/lib/i18n/context", async () => {
  const az = (await import("@/lib/i18n/messages/az")).default as unknown as Record<string, unknown>;
  const t = (key: string) =>
    String(key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], az) ?? key);
  return { useI18n: () => ({ t, locale: "az" }) };
});
import CounterSalesPage from "@/pages/admin/CounterSalesPage";

const base = { posting_date: "2026-12-17T08:36:00Z", payment_method: "cash", needs_owner_reason: null, cashier: { full_name: "Sahibkar" } };
const line = (over: object) => ({
  line_no: 1, list_unit_price: 145, charged_unit_price: 20, price_mismatch: false, reservation_override: false, posted_after_count: false,
  product_variants: { sku: "W-1", products: { product_translations: [{ lang_code: "az", title: "Saat $& dəsti" }] } }, ...over,
});
const changed = { ...base, id: "s33", sale_number: 33, total_amount: 265, status: "posted", counter_sale_lines: [line({ price_mismatch: true })] };
const plain = { ...base, id: "s34", sale_number: 34, total_amount: 290, status: "posted", counter_sale_lines: [] };
const held = { ...base, id: "s35", sale_number: 35, total_amount: 50, status: "needs_owner", needs_owner_reason: "approval", approval_reasons: ["discount_limit"] };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const serve = (all: object[], waiting: () => Response) =>
  mocks.adminFetch.mockImplementation(async (u: string) => (u.includes("status=needs_owner") ? waiting() : json({ items: all, total: all.length })));
const none = () => json({ items: [], total: 0 });

beforeEach(() => { vi.clearAllMocks(); mocks.isAdmin = true; });
afterEach(() => cleanup());

describe("Till sales list: approval tab and notes", () => {
  it("notes the old and new price with the product on that sale only, and shows no tab when nothing waits", async () => {
    serve([plain, changed], none);
    render(React.createElement(CounterSalesPage));
    const note = await screen.findByText("Qiymət dəyişib: 145.00 AZN → 20.00 AZN (Saat $& dəsti)");
    expect(note.closest("tr")?.textContent).toContain("#33");
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it("notes a reserved item, a sale written after a count and a different till amount", async () => {
    serve([{ ...changed, total_mismatch: true, counter_sale_lines: [line({ reservation_override: true, posted_after_count: true })] }], none);
    render(React.createElement(CounterSalesPage));
    await waitFor(() => expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Kassadakı məbləğ fərqli olub",
      "Rezervdəki mal satılıb (Saat $& dəsti)",
      "Sayımdan sonra yazılıb, stoku yoxlayın (Saat $& dəsti)",
    ]));
  });

  it("AC-12: notes a line's own discount on both tabs, beside a changed price only when there is one", async () => {
    const sale = {
      ...held, counter_sale_lines: [
        line({ line_no: 1, discount_type: "percent", discount_value: 10, line_discount: 3 }),
        line({ line_no: 2, discount_type: "amount", discount_value: 5, line_discount: 5, price_mismatch: true, product_variants: { sku: "V", products: null } }),
      ],
    };
    const notes = ["Endirim: Saat $& dəsti, 10% (−3.00 AZN)", "Qiymət dəyişib: 145.00 AZN → 20.00 AZN (V)", "Endirim: V, −5.00 AZN"];
    const shown = () => screen.getAllByRole("listitem").map((li) => li.textContent);
    serve([sale], () => json({ items: [sale], total: 1 }));
    render(React.createElement(CounterSalesPage));
    await waitFor(() => expect(shown()).toEqual(notes));
    fireEvent.click(await screen.findByRole("tab", { name: "Təsdiq gözləyir (1)" }));
    expect(shown()).toEqual(notes);
  });

  it("a sale still waiting for approval says a reserved item is in it, not that it was sold", async () => {
    serve([{ ...held, counter_sale_lines: [line({ reservation_override: true })] }], none);
    render(React.createElement(CounterSalesPage));
    await screen.findByText("Rezervdə olan mal var (Saat $& dəsti)");
    expect(screen.queryByText("Rezervdəki mal satılıb (Saat $& dəsti)")).toBeNull();
  });

  it("the tab lists only waiting sales, and goes away once the last one is approved", async () => {
    let waiting: object[] = [held];
    serve([held, changed], () => json({ items: waiting, total: waiting.length }));
    mocks.adminJson.mockImplementation(async () => { waiting = []; return {}; });
    render(React.createElement(CounterSalesPage));
    fireEvent.click(await screen.findByRole("tab", { name: "Təsdiq gözləyir (1)" }));
    expect(screen.getByText("#35")).toBeTruthy();
    expect(screen.queryByText("#33")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Təsdiq et" }));
    await waitFor(() => expect(screen.queryByRole("tab")).toBeNull());
    expect(mocks.adminJson).toHaveBeenCalledWith("/api/admin/counter/sales/s35/post-pending", expect.anything());
    expect(screen.getByText("#33")).toBeTruthy();
  });

  it("after the last approval a newly held sale does not pull the owner back to the waiting tab", async () => {
    let waiting: object[] = [held];
    serve([held, changed], () => json({ items: waiting, total: waiting.length }));
    mocks.adminJson.mockImplementation(async () => { waiting = waiting.length ? [] : [{ ...held, id: "s36", sale_number: 36 }]; return {}; });
    render(React.createElement(CounterSalesPage));
    fireEvent.click(await screen.findByRole("tab", { name: "Təsdiq gözləyir (1)" }));
    fireEvent.click(screen.getByRole("button", { name: "Təsdiq et" }));
    await waitFor(() => expect(screen.queryByRole("tab")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Təsdiq et" })); // the list still offers it; the reload brings #36
    expect((await screen.findByRole("tab", { name: "Hamısı" })).getAttribute("aria-selected")).toBe("true");
  });

  it("a sale held because stock ran short says so", async () => {
    const short = { ...held, needs_owner_reason: "on_hand", approval_reasons: null };
    serve([short], () => json({ items: [short], total: 1 }));
    render(React.createElement(CounterSalesPage));
    expect(await screen.findByText("stokda mal çatmır")).toBeTruthy();
  });

  it("tells two variants of one product apart by SKU, in line order", async () => {
    const v = (line_no: number, sku: string) => {
      const l = line({ line_no, reservation_override: true });
      return { ...l, product_variants: { ...l.product_variants, sku } };
    };
    serve([{ ...changed, counter_sale_lines: [v(2, "W-M"), v(1, "W-S")] }], none);
    render(React.createElement(CounterSalesPage));
    await waitFor(() => expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Rezervdəki mal satılıb (Saat $& dəsti, W-S)",
      "Rezervdəki mal satılıb (Saat $& dəsti, W-M)",
    ]));
  });

  it("a failed check for waiting sales is shown, not hidden as if none wait", async () => {
    serve([plain], () => json({ error: "Pending down" }, 500));
    render(React.createElement(CounterSalesPage));
    fireEvent.click(await screen.findByRole("tab", { name: /Təsdiq gözləyir/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("Pending down");
  });

  it("a seller gets no tab and asks for no waiting list", async () => {
    mocks.isAdmin = false;
    serve([plain], none);
    render(React.createElement(CounterSalesPage));
    expect(await screen.findByText("#34")).toBeTruthy();
    expect(screen.queryByRole("tab")).toBeNull();
    expect(mocks.adminFetch.mock.calls.some(([u]) => String(u).includes("needs_owner"))).toBe(false);
  });
});
