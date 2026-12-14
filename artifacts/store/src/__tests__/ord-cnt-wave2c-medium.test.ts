// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => {
  const editorState = { html: "<p>Body</p>" };
  return {
    adminFetchSpy: vi.fn(), adminJsonSpy: vi.fn(), navigateSpy: vi.fn(), toastSpy: vi.fn(), createReservationSpy: vi.fn(), insertCouponSpy: vi.fn(),
    orderSingleResults: [] as Array<{ data: unknown; error: { code?: string; message: string } | null }>,
    editorState,
    fakeEditor: { getHTML: () => editorState.html, commands: { setContent: vi.fn((c: string) => { editorState.html = c; }) }, isActive: () => false },
  };
});

vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetchSpy, adminJson: mocks.adminJsonSpy }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));
vi.mock("@/hooks/use-toast", () => ({ toast: mocks.toastSpy }));
vi.mock("wouter", () => ({ Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children), useLocation: () => ["/admin/pages/new/edit", mocks.navigateSpy], useSearch: () => "" }));
vi.mock("@tiptap/react", () => ({ useEditor: () => mocks.fakeEditor, EditorContent: () => React.createElement("div") }));
vi.mock("@/components/admin/page-editor/EditorToolbar", () => ({ EditorToolbar: () => React.createElement("div") }));
// S9: the order page shows the owner's panels to the owner, and reads calls, transfers and marks.
vi.mock("@/lib/hooks/useAdminRole", () => ({
  useAdminRole: () => ({ role: "admin", userId: "u-owner", isAdmin: true, isStaff: false, loading: false }),
}));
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
vi.mock("../../../api-server/src/middlewares/requireStaffOrAdmin", () => ({
  requireStaffOrAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => { req.admin = { from: () => ({}) }; req.user = { id: "staff-1" }; next(); },
  ownerOnly: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../../api-server/src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = { from: () => ({ insert: (row: Record<string, unknown>) => { mocks.insertCouponSpy(row); return { select: () => ({ single: async () => ({ data: { id: "c-1" }, error: null }) }) }; } }) };
    req.user = { id: "admin-1" }; next();
  },
}));
vi.mock("../../../api-server/src/lib/rpc", async () => ({ ...(await vi.importActual<Record<string, unknown>>("../../../api-server/src/lib/rpc")), createReservation: mocks.createReservationSpy }));
vi.mock("../../../api-server/src/lib/audit", () => ({ writeAudit: vi.fn() }));

import reservationsRouter from "../../../api-server/src/routes/admin/reservations";
import couponsRouter from "../../../api-server/src/routes/admin/coupons";
import OrderDetailPage from "@/pages/admin/OrderDetailPage";
import AdminCouponsPage, { toCouponEndOfDayIso } from "@/pages/admin/CouponsPage";
import CounterSalesPage from "@/pages/admin/CounterSalesPage";
import PageEditorPage, { generateSlug } from "@/pages/admin/PageEditorPage";

const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function invoke(routerObj: unknown, method: string, path: string, body: Record<string, unknown> = {}) {
  const stack = (routerObj as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: (e?: unknown) => void) => unknown }> } }> }).stack;
  const layer = stack.find((l) => l.route?.path === path && l.route.methods[method.toLowerCase()]);
  if (!layer?.route) throw new Error(`Missing route ${method} ${path}`);
  let status = 200; let resBody: unknown;
  const req = { headers: {}, query: {}, params: {}, body };
  const res = { status(c: number) { status = c; return this; }, json(b: unknown) { resBody = b; return this; } };
  for (const h of layer.route.stack) {
    let nextCalled = false;
    await h.handle(req, res, (e?: unknown) => { if (e) throw e; nextCalled = true; });
    if (!nextCalled) break;
  }
  return { status, body: resBody as Record<string, unknown> };
}

beforeEach(() => { vi.clearAllMocks(); mocks.adminFetchSpy.mockReset(); mocks.adminJsonSpy.mockReset(); mocks.orderSingleResults = []; mocks.editorState.html = "<p>Body</p>"; });
afterEach(() => { cleanup(); });

describe("Wave 2C Medium ORD + CNT fixes", () => {
  it("ORD-009: POST /admin/reservations delegates number generation to create_reservation RPC", async () => {
    mocks.createReservationSpy
      .mockResolvedValueOnce({ data: { id: "r1", reservation_number: "RES-A1B2C3D4", status: "active" }, error: null })
      .mockResolvedValueOnce({ data: { id: "r2", reservation_number: "RES-E5F60718", status: "active" }, error: null });
    const payload = { variant_id: "00000000-0000-4000-8000-000000000001", quantity: 1, customer_name: "Ali", customer_phone: "+994501112233", agreed_price: 50 };
    const r1 = await invoke(reservationsRouter, "POST", "/admin/reservations", payload);
    const r2 = await invoke(reservationsRouter, "POST", "/admin/reservations", payload);
    expect([r1.status, r2.status]).toEqual([201, 201]);
    expect(r1.body.reservation_number).not.toBe(r2.body.reservation_number);
    expect("reservationNumber" in (mocks.createReservationSpy.mock.calls[0][1] as object)).toBe(false);
  });

  it("ORD-012: OrderDetailPage distinguishes load errors from 404 and surfaces notes/retry failures", async () => {
    mocks.orderSingleResults = [
      { data: null, error: { code: "XX000", message: "DB timeout" } },
      { data: { id: "ord-12345678", status: "pending", customer_name: "A", customer_phone: "+99450", delivery_address: "Baku", created_at: "2026-12-06T10:00:00Z", total_azn: 20, order_items: [], order_admin_notes: { notes: "" } }, error: null },
    ];
    mocks.adminFetchSpy.mockImplementation(async (url: string) =>
      url.endsWith("/notifications") ? jsonRes([{ id: "n1", type: "order_confirmed", channel: "whatsapp", recipient: "+99450", status: "failed", created_at: "2026-12-06T10:00:00Z", attempts: 1, error_message: "boom" }])
        : url.endsWith("/notes") ? jsonRes({ error: "Column missing" }, 500)
          : jsonRes({ error: "Retry failed" }, 500),
    );
    render(React.createElement(OrderDetailPage, { id: "ord-12345678" }));
    expect((await screen.findByRole("alert")).textContent).toContain("DB timeout");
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

  it("ORD-015: rejects >100% percentage coupons and saves date-only expires_at at 23:59:59.999+04:00", async () => {
    expect((await invoke(couponsRouter, "POST", "/admin/coupons", { code: "BAD", discount_type: "percentage", discount_value: 150 })).status).toBe(400);
    expect((await invoke(couponsRouter, "POST", "/admin/coupons", { code: "ZERO", discount_type: "fixed", discount_value: 0 })).status).toBe(400);
    const okApi = await invoke(couponsRouter, "POST", "/admin/coupons", { code: "NY26", discount_type: "percentage", discount_value: 20, expires_at: "2026-12-31" });
    expect(okApi.status).toBe(201);
    expect(new Date(String(mocks.insertCouponSpy.mock.calls[0][0].expires_at)).getTime()).toBeGreaterThan(new Date("2026-12-31T20:00:00+04:00").getTime());

    mocks.adminFetchSpy.mockImplementation(async () => jsonRes([]));
    render(React.createElement(AdminCouponsPage));
    fireEvent.click(await screen.findByRole("button", { name: "Admin.Coupons.newCoupon" }));
    fireEvent.change(screen.getByLabelText("Admin.Coupons.labelCode"), { target: { value: "HUGE" } });
    fireEvent.change(screen.getByLabelText("Admin.Coupons.labelDiscountPercent"), { target: { value: "150" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.Coupons.saveCoupon" }));
    expect((await screen.findByRole("alert")).textContent).toContain("100%");
    expect(mocks.adminFetchSpy.mock.calls.some((c) => c[1]?.method === "POST")).toBe(false);
    expect(toCouponEndOfDayIso("2026-12-31")).toBe("2026-12-31T19:59:59.999Z");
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
