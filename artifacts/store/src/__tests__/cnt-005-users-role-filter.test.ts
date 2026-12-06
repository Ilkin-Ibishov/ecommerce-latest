// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import AdminUsersPage, {
  buildUsersHref,
  parseUsersRoleFilter,
} from "@/pages/admin/UsersPage";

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

// Stub AddStaffModal so we can trigger onCreated directly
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

const ALL_USERS = [
  { id: "u-admin", phone: "+994501111111", full_name: "Boss Admin", role: "admin", order_count: 0, created_at: "2026-01-01T00:00:00Z" },
  { id: "u-cust", phone: "+994502222222", full_name: "Shopper One", role: "customer", order_count: 3, created_at: "2026-01-02T00:00:00Z" },
];

const ADMIN_ONLY = [ALL_USERS[0]];

const STAFF_AFTER_ADD = [
  ...ALL_USERS,
  { id: "u-staff-new", phone: "+994503333333", full_name: "New Cashier", role: "staff", order_count: 0, created_at: "2026-01-03T00:00:00Z" },
];

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("CNT-005: UsersPage URL role filter and refetch on role/staff changes", () => {
  it("refetches with role=admin and resets page to 1 when selecting Admin in the role filter", async () => {
    mocks.adminFetchSpy.mockImplementation(async (url: string) => {
      if (url.includes("role=admin")) {
        return jsonResponse({ users: ADMIN_ONLY, total: 1 });
      }
      return jsonResponse({ users: ALL_USERS, total: 35 });
    });

    const loc = memoryLocation({ path: "/admin/users?page=2", record: true });

    render(
      React.createElement(
        Router,
        { hook: loc.hook, searchHook: loc.searchHook },
        React.createElement(AdminUsersPage),
      ),
    );

    await screen.findByText("Shopper One");
    expect(mocks.adminFetchSpy).toHaveBeenCalledTimes(1);
    expect(String(mocks.adminFetchSpy.mock.calls[0][0])).toContain("page=2");

    // Change role filter to admin while focused; select must remain mounted and focused
    const select = screen.getByLabelText("Admin.Users.filterRole") as HTMLSelectElement;
    select.focus();
    fireEvent.change(select, { target: { value: "admin" } });
    expect(screen.getByLabelText("Admin.Users.filterRole")).toBe(select);
    expect(document.activeElement).toBe(select);

    await waitFor(() => {
      expect(mocks.adminFetchSpy).toHaveBeenCalledTimes(2);
    });

    const secondUrl = String(mocks.adminFetchSpy.mock.calls[1][0]);
    expect(secondUrl).toContain("role=admin");
    expect(secondUrl).toContain("page=1");
    expect(loc.history[loc.history.length - 1]).toBe("/admin/users?role=admin");

    await waitFor(() => {
      expect(screen.queryByText("Shopper One")).toBeNull();
      expect(screen.getByText("Boss Admin")).toBeTruthy();
    });
  });

  it("refetches immediately after AddStaffModal creates a new staff member", async () => {
    let callCount = 0;
    mocks.adminFetchSpy.mockImplementation(async () => {
      callCount += 1;
      if (callCount === 1) {
        return jsonResponse({ users: ALL_USERS, total: ALL_USERS.length });
      }
      return jsonResponse({ users: STAFF_AFTER_ADD, total: STAFF_AFTER_ADD.length });
    });

    const loc = memoryLocation({ path: "/admin/users", record: true });

    render(
      React.createElement(
        Router,
        { hook: loc.hook, searchHook: loc.searchHook },
        React.createElement(AdminUsersPage),
      ),
    );

    await screen.findByText("Boss Admin");
    expect(screen.queryByText("New Cashier")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Admin.Users.addStaff" }));
    fireEvent.click(screen.getByRole("button", { name: "MockConfirmAddStaff" }));

    await screen.findByText("New Cashier");
    expect(mocks.adminFetchSpy).toHaveBeenCalledTimes(2);
  });

  it("preserves ?role=staff on initial load and keeps role in pagination links", async () => {
    mocks.adminFetchSpy.mockResolvedValue(
      jsonResponse({ users: [STAFF_AFTER_ADD[2]], total: 60 }),
    );

    const loc = memoryLocation({ path: "/admin/users?role=staff", record: true });

    const { container } = render(
      React.createElement(
        Router,
        { hook: loc.hook, searchHook: loc.searchHook },
        React.createElement(AdminUsersPage),
      ),
    );

    await screen.findByText("New Cashier");
    expect(String(mocks.adminFetchSpy.mock.calls[0][0])).toContain("role=staff");

    const select = screen.getByLabelText("Admin.Users.filterRole") as HTMLSelectElement;
    expect(select.value).toBe("staff");

    const nextLink = container.querySelector('a[href*="page=2"]') as HTMLAnchorElement | null;
    expect(nextLink).toBeTruthy();
    expect(nextLink?.getAttribute("href")).toBe("/admin/users?page=2&role=staff");
  });

  it("parseUsersRoleFilter and buildUsersHref handle URL params cleanly", () => {
    expect(parseUsersRoleFilter("role=staff")).toBe("staff");
    expect(parseUsersRoleFilter("role=invalid")).toBe("all");
    expect(parseUsersRoleFilter("")).toBe("all");

    expect(buildUsersHref({ page: 1, role: "all" })).toBe("/admin/users");
    expect(buildUsersHref({ page: 2, q: "ali", role: "staff" })).toBe("/admin/users?page=2&q=ali&role=staff");
    expect(buildUsersHref({ page: 1, q: "ali", role: "admin" })).toBe("/admin/users?q=ali&role=admin");
  });
});
