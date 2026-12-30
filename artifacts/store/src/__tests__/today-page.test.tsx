// @vitest-environment jsdom
// The Today page sends one data request and draws every block from it.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { todayResponse } from "@/__tests__/helpers/today-response";

const mocks = vi.hoisted(() => ({ adminJson: vi.fn(), adminFetch: vi.fn() }));
vi.mock("@/lib/admin-fetch", () => ({ adminJson: mocks.adminJson, adminFetch: mocks.adminFetch }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
vi.mock("@/hooks/use-toast", () => ({ toastAdminError: vi.fn(), toast: vi.fn() }));
vi.mock("@/lib/hooks/useAdminRole", async () => {
  const { adminRoleFor } = await import("./helpers/admin-role");
  return { useAdminRole: () => adminRoleFor("admin") };
});

import DashboardPage from "@/pages/admin/DashboardPage";

function renderPage() {
  const { hook } = memoryLocation({ path: "/admin" });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WouterRouter hook={hook}><DashboardPage /></WouterRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("Today page", () => {
  it("sends exactly one data request, to /admin/today", async () => {
    mocks.adminJson.mockResolvedValue(todayResponse({
      onboarding: { data: { done: false, steps: [{ id: "first_product", status: "todo" }] } },
    }));
    renderPage();
    expect(await screen.findByText("Admin.Onboarding.step_first_product")).toBeTruthy();
    expect(mocks.adminJson.mock.calls.map((c) => c[0])).toEqual(["/api/admin/today"]);
    expect(mocks.adminFetch).not.toHaveBeenCalled();
  });

  it("a failed summary shows the notice, and Retry asks again", async () => {
    mocks.adminJson.mockResolvedValueOnce(todayResponse({ summary: null, errors: ["summary"] }));
    mocks.adminJson.mockResolvedValue(todayResponse());
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Admin.Common.retry" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(mocks.adminJson).toHaveBeenCalledTimes(2);
  });

  it("shows the signals-failed line only when the signals section failed", async () => {
    mocks.adminJson.mockResolvedValue(todayResponse({ signals: null }));
    renderPage();
    await screen.findByText("Admin.Shell.todayAllDone");
    expect(screen.queryByText("Admin.Shell.todaySignalsFailed")).toBeNull();
    cleanup();
    mocks.adminJson.mockResolvedValue(todayResponse({ signals: null, errors: ["signals"] }));
    renderPage();
    expect(await screen.findByText("Admin.Shell.todaySignalsFailed")).toBeTruthy();
  });
});
