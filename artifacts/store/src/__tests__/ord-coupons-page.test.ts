// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import AdminCouponsPage from "@/pages/admin/CouponsPage";
import { jsonResponse } from "@/__tests__/helpers/http";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
}));

// #541: these screens follow permissions; the tests render them as the owner.
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor("admin") }; });
vi.mock("@/lib/admin-fetch", () => ({
  adminFetch: mocks.adminFetchSpy,
  adminJson: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  apiUrl: (p: string) => `/api${p}`,
}));

vi.mock("@/lib/i18n/context");

const SAMPLE_COUPON = {
  id: "coupon-1",
  code: "WELCOME10",
  description: "Welcome 10%",
  discount_type: "percentage" as const,
  discount_value: 10,
  min_order_amount: null,
  max_uses: 100,
  max_uses_per_user: 1,
  scope: "category",
  scope_ids: ["cat-1"],
  starts_at: "2026-01-01T00:00:00.000Z",
  used_count: 3,
  is_active: true,
  expires_at: null,
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("ORD-004 & API-006: CouponsPage edit preservation and error handling", () => {
  it("editing a coupon does not wipe max_uses_per_user, scope, or starts_at", async () => {
    mocks.adminFetchSpy.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        return jsonResponse({ success: true });
      }
      return jsonResponse([SAMPLE_COUPON]);
    });

    render(React.createElement(AdminCouponsPage));
    await screen.findByText("WELCOME10");

    // Click Edit button (first icon button in row actions)
    const row = screen.getByText("WELCOME10").closest("tr")!;
    const buttons = row.querySelectorAll("button");
    // buttons[0] is toggleActive, buttons[1] is Edit, buttons[2] is Delete
    fireEvent.click(buttons[1]);

    const descInput = screen.getByLabelText("Admin.Coupons.labelDescription");
    fireEvent.change(descInput, { target: { value: "Updated desc" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.Coupons.saveCoupon" }));

    await waitFor(() => expect(screen.queryByText("Admin.Coupons.saveCoupon")).toBeNull());

    const patchCall = mocks.adminFetchSpy.mock.calls.find((c) => c[1]?.method === "PATCH");
    expect(patchCall).toBeDefined();
    const sentBody = JSON.parse(String(patchCall![1].body));
    expect(sentBody.description).toBe("Updated desc");
    expect("max_uses_per_user" in sentBody).toBe(false);
    expect("scope" in sentBody).toBe(false);
    expect("scope_ids" in sentBody).toBe(false);
    expect("starts_at" in sentBody).toBe(false);

    // Reopen edit and verify a subsequent toggleActive sends only { is_active }
    const rowAfter = screen.getByText("WELCOME10").closest("tr")!;
    fireEvent.click(rowAfter.querySelectorAll("button")[0]);
    await waitFor(() => expect(mocks.adminFetchSpy.mock.calls.filter((c) => c[1]?.method === "PATCH").length).toBe(2));
    const toggleCall = mocks.adminFetchSpy.mock.calls.filter((c) => c[1]?.method === "PATCH")[1];
    expect(JSON.parse(String(toggleCall[1].body))).toEqual({ is_active: false });
  });

  it("shows server error and keeps form open when PATCH fails", async () => {
    mocks.adminFetchSpy.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        return jsonResponse({ error: "Coupon code conflict" }, 409);
      }
      return jsonResponse([SAMPLE_COUPON]);
    });

    render(React.createElement(AdminCouponsPage));
    await screen.findByText("WELCOME10");

    const row = screen.getByText("WELCOME10").closest("tr")!;
    fireEvent.click(row.querySelectorAll("button")[1]);
    fireEvent.click(screen.getByRole("button", { name: "Admin.Coupons.saveCoupon" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Admin.Coupons.errDuplicate");
    expect(screen.getByRole("button", { name: "Admin.Coupons.saveCoupon" })).toBeTruthy();
  });
});
