// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
  couponDeleteResult: { data: null as Record<string, unknown> | null, error: null as { code?: string; message: string } | null },
  agedRows: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetchSpy, adminJson: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? React.createElement("div", null, children) : null),
  DialogContent: ({ children }: { children: React.ReactNode }) => React.createElement("div", null, children),
  DialogHeader: ({ children }: { children: React.ReactNode }) => React.createElement("div", null, children),
  DialogTitle: ({ children }: { children: React.ReactNode }) => React.createElement("h2", null, children),
  DialogDescription: ({ children }: { children: React.ReactNode }) => React.createElement("p", null, children),
}));
vi.mock("../../../api-server/src/lib/supabase", () => ({
  getSupabase: () => ({ auth: { getUser: async () => ({ data: { user: { id: "actor-1" } }, error: null }) } }),
  getAdminSupabase: () => ({
    from: (table: string) => {
      if (table === "users") {
        const q: Record<string, unknown> = { single: async () => ({ data: { role: "admin" }, error: null }), maybeSingle: async () => ({ data: { role: "admin" }, error: null }) };
        q.eq = () => q; // chainable: the store scope adds .eq("store_id", ...)
        return { select: () => ({ eq: () => q }) };
      }
      if (table === "coupons") {
        return { delete: () => ({ eq: () => ({ eq: () => ({ select: () => ({ maybeSingle: async () => mocks.couponDeleteResult }) }) }) }) };
      }
      if (table === "reservations_view") {
        // Mirrors the route's PostgREST chain: .neq(hold type).or(threshold filter).order().order().range()
        let rows = mocks.agedRows;
        const chain = {
          or: (filter: string) => {
            const lte = /created_at\.lte\.\"?([^\",)]+)/.exec(filter)?.[1];
            rows = mocks.agedRows.filter((r) => r.effective_status === "expired" || (lte !== undefined && String(r.created_at) <= lte));
            return chain;
          },
          eq: () => chain, // store_id filter
          neq: () => chain, // S4: the aged list leaves out order holds
          order: () => chain,
          range: async () => ({ data: rows, count: rows.length, error: null }),
        };
        return { select: () => chain };
      }
      return {};
    },
  }),
}));
vi.mock("../../../api-server/src/lib/audit", () => ({ writeAudit: vi.fn() }));

import AdminCouponsPage from "@/pages/admin/CouponsPage";
import { AgedReservationsList } from "@/components/admin/AgedReservationsList";
import { CreateDepositModal } from "@/components/admin/CreateDepositModal";
import { ReceiptBody } from "@/components/admin/counter/ReceiptBody";
import couponsRouter from "../../../api-server/src/routes/admin/coupons";
import reservationsRouter from "../../../api-server/src/routes/admin/reservations";
import { csvCell, buildOrdersCsv } from "../../../api-server/src/routes/admin/orders";

const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function invokeRouter(routerObj: unknown, method: string, path: string, query: Record<string, string> = {}, params: Record<string, string> = {}) {
  const stack = (routerObj as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: (e?: unknown) => void) => unknown }> } }> }).stack;
  const layer = stack.find((l) => l.route?.path === path && l.route.methods[method.toLowerCase()]);
  if (!layer?.route) throw new Error(`Missing route ${method} ${path}`);
  let status = 200;
  let body: unknown;
  const res = { status(c: number) { status = c; return this; }, json(b: unknown) { body = b; return this; } };
  const req = { headers: { authorization: "Bearer tok" }, store: { id: "s1", slug: "s", status: "active" }, query, params, body: {} };
  for (const h of layer.route.stack) {
    let nextCalled = false;
    await h.handle(req, res, (e?: unknown) => { if (e) throw e; nextCalled = true; });
    if (!nextCalled) break;
  }
  return { status, body };
}

beforeEach(() => { vi.clearAllMocks(); mocks.couponDeleteResult = { data: null, error: null }; mocks.agedRows = []; });
afterEach(() => { cleanup(); });

describe("Wave 2B Medium ORD fixes", () => {
  it("ORD-006: CouponsPage confirms delete via ConfirmDialog and surfaces 409 FK errors", async () => {
    const coupon = { id: "c1", code: "USED10", description: null, discount_type: "percentage", discount_value: 10, min_order_amount: null, max_uses: null, used_count: 1, is_active: true, expires_at: null };
    mocks.adminFetchSpy.mockImplementation(async (_u: string, init?: RequestInit) =>
      init?.method === "DELETE" ? jsonRes({ error: "Cannot delete a coupon that has been used in orders. Deactivate it instead." }, 409) : jsonRes([coupon]),
    );
    render(React.createElement(AdminCouponsPage));
    await screen.findByText("USED10");

    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.delete" }));
    expect(mocks.adminFetchSpy.mock.calls.some((c) => c[1]?.method === "DELETE")).toBe(false);

    const confirmButtons = screen.getAllByRole("button", { name: "Admin.Common.delete" });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Deactivate it instead");
    expect(screen.getByText("USED10")).toBeTruthy();

    mocks.couponDeleteResult = { data: null, error: { code: "23503", message: "fk" } };
    const apiRes = await invokeRouter(couponsRouter, "DELETE", "/admin/coupons/:id", {}, { id: "c1" });
    expect(apiRes.status).toBe(409);
    expect((apiRes.body as { error: string }).error).toContain("Deactivate it instead");
  });

  it("ORD-007: AgedReservationsList sends days param and API rejects invalid days with 400", async () => {
    mocks.adminFetchSpy.mockResolvedValue(jsonRes([]));
    render(React.createElement(AgedReservationsList, { isOwner: true }));
    await waitFor(() => expect(mocks.adminFetchSpy).toHaveBeenCalledWith("/api/admin/reservations/aged?days=30"));

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "60" } });
    await waitFor(() => expect(mocks.adminFetchSpy).toHaveBeenCalledWith("/api/admin/reservations/aged?days=60"));

    const bad = await invokeRouter(reservationsRouter, "GET", "/admin/reservations/aged", { days: "abc" });
    expect(bad.status).toBe(400);

    const now = Date.now();
    mocks.agedRows = [
      { id: "old", status: "active", effective_status: "active", created_at: new Date(now - 65 * 86400e3).toISOString(), expires_at: null },
      { id: "new", status: "active", effective_status: "active", created_at: new Date(now - 10 * 86400e3).toISOString(), expires_at: null },
    ];
    const ok = await invokeRouter(reservationsRouter, "GET", "/admin/reservations/aged", { days: "60" });
    expect(ok.status).toBe(200);
    expect((ok.body as { items: Array<{ id: string }> }).items.map((r) => r.id)).toEqual(["old"]);
  });

  it("ORD-008: CreateDepositModal resets customer fields on reopen and updates price across variants", async () => {
    mocks.adminFetchSpy.mockResolvedValue(jsonRes({ items: [{ variant_id: "v1", sku: "S1", title: "Item 1", price: 42, available: 2 }] }));
    const { rerender } = render(React.createElement(CreateDepositModal, { open: true, onClose: vi.fn(), onCreated: vi.fn() }));
    fireEvent.change(screen.getByLabelText("Admin.Reservations.customerName"), { target: { value: "Orkhan" } });
    fireEvent.change(screen.getByLabelText("Admin.Reservations.itemVariant"), { target: { value: "S1" } });
    fireEvent.click(await screen.findByText(/Item 1/));
    expect((screen.getByLabelText("Admin.Reservations.agreedPrice") as HTMLInputElement).value).toBe("42");

    rerender(React.createElement(CreateDepositModal, { open: false, onClose: vi.fn(), onCreated: vi.fn() }));
    rerender(React.createElement(CreateDepositModal, { open: true, onClose: vi.fn(), onCreated: vi.fn() }));
    expect((screen.getByLabelText("Admin.Reservations.customerName") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Admin.Reservations.agreedPrice") as HTMLInputElement).value).toBe("");
  });

  it("ORD-010: ReceiptBody prints gross line amounts so lines - discount === total", () => {
    render(React.createElement(ReceiptBody, {
      id: "inpage-receipt",
      sale: {
        sale_number: 7, sold_at: "2026-12-06T10:00:00Z", payment_method: "cash", status: "posted",
        bundle_discount: 15, owner_discount: 5, total_amount: 80,
        lines: [
          { line_no: 1, quantity: 2, charged_unit_price: 50, net_line_total: 80, product_variants: { sku: "SKU1", products: { product_translations: [{ lang_code: "en", title: "Kettle" }] } } },
        ],
      },
      shop: { name: "Test Shop", phone: "" },
      locale: "en",
      labels: { defaultTitle: "Receipt", salePrefix: "Sale", voidedSuffix: " (VOID)", cashierLabel: "Cashier:", productFallback: "Item", discountLabel: "Discount:", totalLabel: "TOTAL:", paymentMethodLabel: "Pay:", paymentMethods: { cash: "Cash" }, thankYou: "Thanks", currencyCode: "AZN", showLineCurrency: true },
    }));
    expect(screen.getByText("100.00 AZN")).toBeTruthy();
    expect(screen.getByText("−20.00 AZN")).toBeTruthy();
    expect(screen.getByText("80.00 AZN")).toBeTruthy();
  });

  it("ORD-011 & API-008: csvCell neutralizes formula prefixes and quotes every cell", () => {
    expect(csvCell("=1+1")).toBe('"\'=1+1"');
    expect(csvCell('=HYPERLINK("http://x")')).toBe('"\'=HYPERLINK(""http://x"")"');
    expect(csvCell("+994501112233")).toBe('"\'+994501112233"');
    expect(csvCell("-1")).toBe('"\'-1"');
    expect(csvCell("@SUM(A1)")).toBe('"\'@SUM(A1)"');
    expect(csvCell("\tcmd")).toBe('"\'\tcmd"');
    expect(csvCell("\rcmd")).toBe('"\'\rcmd"');
    expect(csvCell("a,b")).toBe('"a,b"');

    const csv = buildOrdersCsv([{
      id: "abcdef12-0000-0000-0000-000000000000", status: "pending",
      customer_name: '=HYPERLINK("http://x")', customer_phone: "+99450,1234567",
      delivery_address: "Baku, Street 1", notes: "@note",
      total_azn: 25, discount_azn: 0, delivery_fee_azn: null, created_at: "2026-12-06T10:00:00Z",
    }]);
    const lines = csv.split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('"\'=HYPERLINK(""http://x"")"');
    expect(lines[1]).toContain('"\'+99450,1234567"');
    // Split on `","` confirms exact 10 quoted columns even with commas inside phone & address
    expect(lines[1].split('","')).toHaveLength(10);
  });
});
