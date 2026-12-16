// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import AdminUsersPage, { buildUsersHref } from "@/pages/admin/UsersPage";
import StaffSection from "@/pages/admin/settings/StaffSection";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
}));

vi.mock("@/lib/admin-fetch", () => ({
  adminFetch: mocks.adminFetchSpy,
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: "caller-admin-1" } } }),
    },
  }),
}));

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k, locale: "en" }),
}));

vi.mock("@/components/admin/AddStaffModal", () => ({
  AddStaffModal: ({
    open,
    onCreated,
    onClose,
  }: {
    open: boolean;
    onCreated: () => void;
    onClose: () => void;
  }) =>
    open
      ? React.createElement(
          "div",
          { "data-testid": "add-staff-modal" },
          React.createElement(
            "button",
            {
              type: "button",
              onClick: () => {
                onCreated();
                onClose();
              },
            },
            "MockConfirmAddStaff",
          ),
        )
      : null,
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const CUSTOMERS = [
  { id: "u-cust", phone: "+994502222222", full_name: "Shopper One", role: "customer", order_count: 3, created_at: "2026-01-02T00:00:00Z" },
];

const TEAM = [
  { id: "u-admin", phone: "+994501111111", full_name: "Boss Admin", role: "admin", order_count: 0, created_at: "2026-01-01T00:00:00Z" },
  { id: "u-staff", phone: "+994503333333", full_name: "Cashier One", role: "staff", order_count: 0, created_at: "2026-01-03T00:00:00Z" },
];

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("Customers page & Settings Staff module (#404)", () => {
  it("UsersPage requests role=customer only and hides all staff controls", async () => {
    mocks.adminFetchSpy.mockImplementation(async () => jsonResponse({ users: CUSTOMERS, total: 1 }));
    const loc = memoryLocation({ path: "/admin/users?page=2", record: true });

    render(
      React.createElement(
        Router,
        { hook: loc.hook, searchHook: loc.searchHook },
        React.createElement(AdminUsersPage),
      ),
    );

    await screen.findByText("Shopper One");
    const url = String(mocks.adminFetchSpy.mock.calls[0][0]);
    expect(url).toContain("role=customer");
    expect(url).toContain("page=2");
    expect(screen.queryByLabelText("Admin.Users.filterRole")).toBeNull();
    expect(screen.queryByText("Admin.Users.addStaff")).toBeNull();
    expect(screen.queryByLabelText("Admin.Users.changeRole")).toBeNull();
  });

  it("buildUsersHref builds paginated and searched customer URLs", () => {
    expect(buildUsersHref({})).toBe("/admin/users");
    expect(buildUsersHref({ page: 2, q: "ali" })).toBe("/admin/users?page=2&q=ali");
  });

  it("StaffSection requests role=team and refreshes when a staff member is added", async () => {
    let calls = 0;
    mocks.adminFetchSpy.mockImplementation(async () => {
      calls++;
      return jsonResponse({ users: TEAM, total: calls === 1 ? 2 : 3 });
    });

    const loc = memoryLocation({ path: "/admin/settings", record: true });
    render(
      React.createElement(
        Router,
        { hook: loc.hook, searchHook: loc.searchHook },
        React.createElement(StaffSection),
      ),
    );

    await screen.findByText("Boss Admin");
    expect(String(mocks.adminFetchSpy.mock.calls[0][0])).toContain("role=team");

    fireEvent.click(screen.getByText("Admin.Users.addStaff"));
    fireEvent.click(await screen.findByText("MockConfirmAddStaff"));

    await waitFor(() => {
      expect(mocks.adminFetchSpy).toHaveBeenCalledTimes(2);
    });
  });

  it("StaffSection allows changing a staff member role via confirmation dialog", async () => {
    mocks.adminFetchSpy.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        expect(url).toContain("/admin/users/u-staff/role");
        return jsonResponse({ ok: true });
      }
      return jsonResponse({ users: TEAM, total: 2 });
    });

    const loc = memoryLocation({ path: "/admin/settings", record: true });
    render(
      React.createElement(
        Router,
        { hook: loc.hook, searchHook: loc.searchHook },
        React.createElement(StaffSection),
      ),
    );

    await screen.findByText("Cashier One");
    const selects = screen.getAllByLabelText("Admin.Users.changeRole") as HTMLSelectElement[];
    fireEvent.change(selects[1], { target: { value: "courier" } });
    fireEvent.click(await screen.findByText("Admin.Common.confirm"));

    await waitFor(() => {
      expect(mocks.adminFetchSpy).toHaveBeenCalledWith(
        expect.stringContaining("/admin/users/u-staff/role"),
        expect.objectContaining({ method: "PATCH" }),
      );
    });
  });
});
