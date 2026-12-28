// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";

const adminJson = vi.hoisted(() => vi.fn());
vi.mock("@/lib/i18n/context");
vi.mock("@/lib/admin-fetch", async () => {
  const { ApiError } = await import("@/lib/api-client");
  return { adminJson, AdminApiError: ApiError };
});
vi.mock("@/lib/hooks/useAdminRole", async () => {
  const { adminRoleFor } = await import("./helpers/admin-role");
  return { useAdminRole: () => adminRoleFor("admin") };
});
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) =>
    React.createElement("a", { href }, children),
}));

import CounterCustomerPage from "@/pages/admin/CounterCustomerPage";

afterEach(() => {
  cleanup();
  adminJson.mockReset();
});

describe("CounterCustomerPage Limit card (#784)", () => {
  it.each([
    [100, "100.00 AZN"],
    [10000, "10 000.00 AZN"],
  ])("renders %s without clipping using whitespace-nowrap and responsive grid/typography", async (limit, expectedText) => {
    adminJson.mockResolvedValueOnce({
      id: "c1",
      name: "Test Customer",
      phone: "+994501112233",
      balance: 25,
      own_limit: limit,
      effective_limit: limit,
      owed_since: null,
      paid_total: 50,
      overdue: false,
      sales: [],
      entries: [],
    });

    const { container } = render(React.createElement(CounterCustomerPage, { id: "c1" }));
    const limitAmount = await screen.findByText(expectedText);
    expect(limitAmount.className).toContain("whitespace-nowrap");
    expect(limitAmount.className).toContain("text-lg");
    const dl = container.querySelector("dl");
    expect(dl?.className).toContain("grid-cols-1");
    expect(dl?.className).toContain("sm:grid-cols-2");
    expect(dl?.className).toContain("lg:grid-cols-4");
  });
});
