// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import AdminUsersPage, { buildUsersHref } from "@/pages/admin/UsersPage";
import TeamPage from "@/pages/admin/TeamPage";
import { jsonResponse } from "@/__tests__/helpers/http";
import { adminRoleFor } from "@/__tests__/helpers/admin-role";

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

vi.mock("@/lib/i18n/context");

// #542: the team list moved from Settings › Staff to the Team module; the owner manages it.
vi.mock("@/lib/hooks/useAdminRole", () => ({ useAdminRole: () => adminRoleFor("admin", { userId: "caller-admin-1" }) }));
vi.mock("@/lib/admin-plan", () => ({ loadPlan: () => Promise.reject(new Error("offline")) }));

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

describe("Customers page & Team module (#404, #542)", () => {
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

  it("TeamPage requests role=team and refreshes when a staff member is added", async () => {
    const teamCalls = () => mocks.adminFetchSpy.mock.calls.filter(([url]) => String(url).includes("/admin/users?"));
    mocks.adminFetchSpy.mockImplementation(async (url: string) =>
      String(url).includes("/admin/roles") ? jsonResponse([]) : jsonResponse({ users: TEAM, total: teamCalls().length === 1 ? 2 : 3 }));

    const loc = memoryLocation({ path: "/admin/team", record: true });
    render(
      React.createElement(
        Router,
        { hook: loc.hook, searchHook: loc.searchHook },
        React.createElement(TeamPage),
      ),
    );

    await screen.findByText("Boss Admin");
    expect(String(teamCalls()[0][0])).toContain("role=team");

    fireEvent.click(screen.getByText("Admin.Users.addStaff"));
    fireEvent.click(await screen.findByText("MockConfirmAddStaff"));

    await waitFor(() => {
      expect(teamCalls()).toHaveLength(2);
    });
  });

  it("TeamPage changes a staff member's role via a confirmation dialog", async () => {
    mocks.adminFetchSpy.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        expect(url).toContain("/admin/users/u-staff/role");
        return jsonResponse({ ok: true });
      }
      if (String(url).includes("/admin/roles")) return jsonResponse([]);
      return jsonResponse({ users: TEAM, total: 2 });
    });

    const loc = memoryLocation({ path: "/admin/team", record: true });
    render(
      React.createElement(
        Router,
        { hook: loc.hook, searchHook: loc.searchHook },
        React.createElement(TeamPage),
      ),
    );

    await screen.findByText("Cashier One");
    // The owner's row shows the role as text; the seller's row has the picker.
    const selects = screen.getAllByLabelText("Admin.Team.roleOf") as HTMLSelectElement[];
    expect(selects).toHaveLength(1);
    fireEvent.change(selects[0], { target: { value: "courier" } });
    fireEvent.click(await screen.findByText("Admin.Team.changeConfirm"));

    await waitFor(() => {
      expect(mocks.adminFetchSpy).toHaveBeenCalledWith(
        expect.stringContaining("/admin/users/u-staff/role"),
        expect.objectContaining({ method: "PATCH" }),
      );
    });
  });
});
