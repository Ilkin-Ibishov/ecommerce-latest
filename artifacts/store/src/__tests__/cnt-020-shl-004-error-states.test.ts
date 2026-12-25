// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
  adminJsonSpy: vi.fn(),
  supabaseFromSpy: vi.fn(),
  toastSpy: vi.fn(),
  confirmOpts: null as null | { onConfirm: () => Promise<void> },
}));

// #541: these screens follow permissions; the tests render them as the owner.
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor("admin") }; });
vi.mock("wouter", () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin/users", vi.fn()],
  useSearch: () => "",
}));
vi.mock("@/lib/admin-fetch", () => ({
  adminFetch: mocks.adminFetchSpy,
  adminJson: mocks.adminJsonSpy,
}));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
vi.mock("@/hooks/use-toast", () => ({ toast: mocks.toastSpy }));
vi.mock("@/lib/hooks/useConfirm", () => ({
  useConfirm: () => ({
    confirm: (opts: { onConfirm: () => Promise<void> }) => {
      mocks.confirmOpts = opts;
    },
    dialogProps: { open: false, title: "", message: "", onConfirm: vi.fn(), onCancel: vi.fn() },
  }),
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "admin-1" } } }) },
    from: mocks.supabaseFromSpy,
  }),
}));

import AdminUsersPage from "@/pages/admin/UsersPage";
import BannersPage from "@/pages/admin/BannersPage";
import CommentsPage from "@/pages/admin/CommentsPage";
import PagesPage from "@/pages/admin/PagesPage";
import { AgedReservationsList } from "@/components/admin/AgedReservationsList";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.confirmOpts = null;
});
afterEach(() => cleanup());

describe("CNT-020 & SHL-004: load errors, loading state, and mutation failure feedback", () => {
  it("CNT-020: UsersPage shows loading indicator first, then error alert (not empty state) when API fails", async () => {
    let rejectFetch!: (err: unknown) => void;
    mocks.adminFetchSpy.mockImplementationOnce(
      () => new Promise((_, rej) => { rejectFetch = rej; }),
    );
    render(React.createElement(AdminUsersPage));
    expect(await screen.findByText("Admin.Common.loading")).toBeTruthy();

    rejectFetch(new Error("API unavailable"));
    expect((await screen.findByRole("alert")).textContent).toContain("API unavailable");
    expect(screen.queryByText("Admin.Users.emptyState")).toBeNull();
  });

  it("CNT-020: BannersPage and CommentsPage show error alert without empty state when load fails", async () => {
    mocks.supabaseFromSpy.mockImplementation((table: string) => {
      if (table === "products") {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                order: async () => ({ data: [], error: null }),
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          order: () => ({
            order: async () => ({ data: null, error: { message: "Banners failed" } }),
          }),
        }),
      };
    });
    render(React.createElement(BannersPage));
    // D1 (tenant isolation test 2026-12-19): the database's own text stays off the page.
    const bannersAlert = (await screen.findByRole("alert")).textContent;
    expect(bannersAlert).toContain("Admin.Common.error");
    expect(bannersAlert).not.toContain("Banners failed");
    expect(screen.queryByText("Admin.Banners.emptyState")).toBeNull();
    cleanup();

    // S12c: the page reads reviews from GET /admin/comments.
    mocks.adminJsonSpy.mockRejectedValueOnce(new Error("Comments failed"));
    render(React.createElement(CommentsPage));
    expect((await screen.findByRole("alert")).textContent).toContain("Comments failed");
    expect(screen.queryByText("Admin.Comments.emptyPending")).toBeNull();
  });

  it("SHL-004: PagesPage delete routes through adminJson and reports error instead of deleted toast", async () => {
    mocks.adminJsonSpy
      .mockResolvedValueOnce([
        { id: "p1", slug: "about", is_system: false, published: true, show_in_header: false, show_in_footer: false, sort_order: 0, created_at: "", updated_at: "", page_translations: [{ id: "t1", locale: "az", title: "About" }] },
      ])
      .mockRejectedValueOnce(new Error("Delete refused"));

    render(React.createElement(PagesPage));
    await screen.findByText("About");
    fireEvent.click(screen.getByTitle("Admin.Common.delete"));
    await mocks.confirmOpts!.onConfirm();

    expect(mocks.toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive", description: "Delete refused" }),
    );
  });

  it("SHL-004: AgedReservationsList shows inline role=alert + toast instead of window.alert", async () => {
    const alertSpy = vi.fn();
    vi.stubGlobal("alert", alertSpy);
    mocks.adminFetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify([
        { id: "r1", reservation_number: "RES-1", customer_name: "Ali", customer_phone: "+994501112233", agreed_price: 50, paid_amount: 10, quantity: 1, status: "active", effective_status: "active", created_at: "2026-01-01T00:00:00Z" },
      ]), { status: 200 }),
    );
    mocks.adminJsonSpy.mockRejectedValueOnce(new Error("Cannot release"));

    render(React.createElement(AgedReservationsList, { canRelease: true }));
    await screen.findByText("RES-1");
    fireEvent.click(screen.getByRole("button", { name: "Admin.Reservations.release" }));
    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.confirm" }));

    expect(alertSpy).not.toHaveBeenCalled();
    expect((await screen.findByRole("alert")).textContent).toContain("Admin.Reservations.releaseReasonRequired");

    fireEvent.change(screen.getByPlaceholderText("Admin.Reservations.releaseReasonPlaceholder"), { target: { value: "Forfeited" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.confirm" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Cannot release"));
    expect(alertSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
