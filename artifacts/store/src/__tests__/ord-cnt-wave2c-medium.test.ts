// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => {
  const editorState = { html: "<p>Body</p>" };
  return {
    adminFetchSpy: vi.fn(), adminJsonSpy: vi.fn(), navigateSpy: vi.fn(), toastSpy: vi.fn(),
    orderSingleResults: [] as Array<{ data: unknown; error: { code?: string; message: string } | null }>,
    editorState,
    fakeEditor: { getHTML: () => editorState.html, commands: { setContent: vi.fn((c: string) => { editorState.html = c; }) }, isActive: () => false },
  };
});

vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetchSpy, adminJson: mocks.adminJsonSpy }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
vi.mock("@/hooks/use-toast", () => ({ toast: mocks.toastSpy }));
vi.mock("wouter", () => ({ Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children), useLocation: () => ["/admin/pages/new/edit", mocks.navigateSpy], useSearch: () => "" }));
vi.mock("@tiptap/react", () => ({ useEditor: () => mocks.fakeEditor, EditorContent: () => React.createElement("div") }));
vi.mock("@/components/admin/page-editor/EditorToolbar", () => ({ EditorToolbar: () => React.createElement("div") }));
// S9: the order page shows the owner's panels to the owner, and reads calls, transfers and marks.
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor("admin", { userId: "u-owner" }) }; });
vi.mock("@/lib/queries/order-desk", () => ({
  getOrderCalls: async () => [],
  getOrderTransfers: async () => [],
  getOrderMarks: async () => new Map(),
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }) },
    from: (table: string) => ({ select: () => ({ eq: () => ({ single: async () => (table === "orders" ? mocks.orderSingleResults.shift() ?? { data: null, error: null } : { data: { role: "admin" }, error: null }) }) }) }),
  }),
}));
import OrderDetailPage from "@/pages/admin/OrderDetailPage";
import AdminCouponsPage, { toCouponEndOfDayIso } from "@/pages/admin/CouponsPage";
import CounterSalesPage from "@/pages/admin/CounterSalesPage";
import PageEditorPage, { generateSlug } from "@/pages/admin/PageEditorPage";
import { jsonResponse as jsonRes } from "@/__tests__/helpers/http";

beforeEach(() => { vi.clearAllMocks(); mocks.adminFetchSpy.mockReset(); mocks.adminJsonSpy.mockReset(); mocks.orderSingleResults = []; mocks.editorState.html = "<p>Body</p>"; });
afterEach(() => { cleanup(); });

describe("Wave 2C Medium ORD + CNT fixes", () => {
  it("ORD-012: OrderDetailPage distinguishes load errors from 404 and surfaces notes/retry failures", async () => {
    mocks.orderSingleResults = [
      { data: null, error: { code: "XX000", message: "DB timeout" } },
      { data: { id: "ord-12345678", status: "pending", customer_name: "A", customer_phone: "+99450", delivery_address: "Baku", created_at: "2026-12-06T10:00:00Z", total_azn: 20, order_items: [], order_admin_notes: { notes: "" } }, error: null },
    ];
    mocks.adminFetchSpy.mockImplementation(async (url: string) =>
      url.endsWith("/notifications") ? jsonRes([{ id: "n1", type: "status_changed", channel: "whatsapp", recipient: "+99450", status: "failed", created_at: "2026-12-06T10:00:00Z", attempts: 1, error_message: "boom", retryable: true }])
        : url.endsWith("/notes") ? jsonRes({ error: "Column missing" }, 500)
          : jsonRes({ error: "Retry failed" }, 500),
    );
    render(React.createElement(OrderDetailPage, { id: "ord-12345678" }));
    // D1 (tenant isolation test 2026-12-19): a load error shows the safe fallback, never the database text.
    const loadAlert = (await screen.findByRole("alert")).textContent;
    expect(loadAlert).toContain("Admin.Common.error");
    expect(loadAlert).not.toContain("DB timeout");
    expect(screen.queryByText("Admin.OrderDetail.notFound")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.retry" }));
    await screen.findByText("Admin.OrderDetail.saveNotes");
    fireEvent.click(screen.getByRole("button", { name: "Admin.OrderDetail.saveNotes" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Column missing");
    expect(screen.getByRole("button", { name: "Admin.OrderDetail.saveNotes" })).toBeTruthy();

    fireEvent.click(screen.getByText(/Admin\.OrderDetail\.sectionNotifications/));
    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.retry" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Retry failed");
    expect(screen.getByRole("button", { name: "Admin.OrderDetail.saveStatus" })).toBeTruthy();

    cleanup();
    mocks.orderSingleResults = [{ data: null, error: { code: "PGRST116", message: "0 rows" } }];
    render(React.createElement(OrderDetailPage, { id: "missing" }));
    expect(await screen.findByText("Admin.OrderDetail.notFound")).toBeTruthy();
  });

  it("ORD-015: AdminCouponsPage rejects >100% percentage coupons and formats date-only expires_at", async () => {
    mocks.adminFetchSpy.mockImplementation(async () => jsonRes([]));
    render(React.createElement(AdminCouponsPage));
    fireEvent.click(await screen.findByRole("button", { name: "Admin.Coupons.newCoupon" }));
    fireEvent.change(screen.getByLabelText("Admin.Coupons.labelCode"), { target: { value: "HUGE" } });
    fireEvent.change(screen.getByLabelText("Admin.Coupons.labelDiscountPercent"), { target: { value: "150" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.Coupons.saveCoupon" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Admin.Coupons.errPercentMax");
    expect(mocks.adminFetchSpy.mock.calls.some((c) => c[1]?.method === "POST")).toBe(false);
    expect(toCouponEndOfDayIso("2026-12-31")).toBe("2026-12-31T19:59:59.999Z");
  });

  it.each(["2026-13-45", "not-a-date"])("toCouponEndOfDayIso passes the invalid date %s through for the API to reject", (value) => {
    expect(toCouponEndOfDayIso(value)).toBe(value);
  });

  it("ORD-018: CounterSalesPage shows error+retry, empty state, and accessible void dialog", async () => {
    mocks.adminFetchSpy.mockImplementation(async () => jsonRes({ error: "Sales down" }, 500));
    render(React.createElement(CounterSalesPage));
    expect((await screen.findByRole("alert")).textContent).toContain("Sales down");
    mocks.adminFetchSpy.mockImplementation(async (u: string) => jsonRes(u.includes("flagged") ? { lines: [], sales: [] } : []));
    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.retry" }));
    expect(await screen.findByText("Admin.Common.noResults")).toBeTruthy();

    cleanup();
    const sale = { id: "s1", sale_number: 42, posting_date: "2026-12-06T10:00:00Z", payment_method: "cash", total_amount: 30, status: "posted", needs_owner_reason: null };
    mocks.adminFetchSpy.mockImplementation(async (u: string) => jsonRes(u.includes("flagged") ? { lines: [], sales: [] } : [sale]));
    let resolveVoid!: (v: unknown) => void;
    mocks.adminJsonSpy.mockImplementationOnce(() => new Promise((r) => { resolveVoid = r; }));

    render(React.createElement(CounterSalesPage));
    fireEvent.click(await screen.findByRole("button", { name: "Admin.Counter.voidSale" }));
    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.cancel" }));
    expect(mocks.adminJsonSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Admin.Counter.voidSale" }));
    fireEvent.change(screen.getByLabelText("Admin.Counter.voidPrompt"), { target: { value: "Customer return" } });
    const submitBtns = screen.getAllByRole("button", { name: "Admin.Counter.voidSale" });
    fireEvent.click(submitBtns[submitBtns.length - 1]);
    await waitFor(() => expect(mocks.adminJsonSpy).toHaveBeenCalledWith("/api/admin/counter/sales/s1/void", expect.objectContaining({ method: "POST" })));
    expect((screen.getByRole("button", { name: "Admin.Common.cancel" }) as HTMLButtonElement).disabled).toBe(true);
    resolveVoid(sale);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Admin.Common.cancel" })).toBeNull());
  });

  it("CNT-016: transliterates AZ/RU slugs and retries failed translation PUT without duplicate POST", async () => {
    expect(generateSlug("Çatdırılma şərtləri")).toBe("catdirilma-sertleri");
    expect(generateSlug("Доставка и оплата")).toBe("dostavka-i-oplata");
    expect(generateSlug("İstifadə qaydaları")).toBe("istifade-qaydalari");
    mocks.adminJsonSpy
      .mockResolvedValueOnce({ id: "page-new-1", slug: "about-us", is_system: false, published: false, show_in_header: false, show_in_footer: false, sort_order: 0 })
      .mockRejectedValueOnce(new Error("PUT failed"))
      .mockResolvedValue({});
    render(React.createElement(PageEditorPage, { pageId: "new" }));
    fireEvent.click(screen.getByRole("tab", { name: "English" }));
    fireEvent.change(screen.getByLabelText("Admin.PageEditor.title"), { target: { value: "About Us" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.save" }));
    await waitFor(() => expect(mocks.adminJsonSpy).toHaveBeenCalledTimes(2));
    expect(JSON.parse(String(mocks.adminJsonSpy.mock.calls[0][1].body)).slug).toBe("about-us");
    expect(mocks.navigateSpy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.save" }));
    await waitFor(() => expect(mocks.navigateSpy).toHaveBeenCalledWith("/admin/pages/page-new-1/edit", { replace: true }));
    expect(mocks.adminJsonSpy.mock.calls[2][1].method).toBe("PATCH");
  });
});
