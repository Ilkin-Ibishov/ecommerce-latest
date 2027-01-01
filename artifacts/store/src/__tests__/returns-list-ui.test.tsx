// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const mocks = vi.hoisted(() => ({ adminJson: vi.fn() }));

vi.mock("@/lib/hooks/useAdminRole", async () => {
  const { adminRoleFor } = await import("./helpers/admin-role");
  return { useAdminRole: () => adminRoleFor("admin") };
});
vi.mock("@/lib/admin-fetch", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin-fetch")>("@/lib/admin-fetch");
  return { ...actual, adminJson: mocks.adminJson };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", async () => {
  const { getT } = await import("@/lib/i18n/messages");
  const value = { t: getT("en"), locale: "en" };
  return { useI18n: () => value };
});

import ReturnsPage from "@/pages/admin/ReturnsPage";

function makeReturn(i: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `ret-${i}`,
    return_number: 100 + i,
    source: "counter_sale",
    sale_id: `sale-${i}`,
    sale_number: 200 + i,
    order_id: null,
    order_number: null,
    status: "needs_owner",
    refund_total: 10 + i,
    fee_refund: 0,
    order_method: null,
    note: null,
    created_by: "u-1",
    created_at: "2026-12-20T10:00:00Z",
    reject_reason: null,
    ...overrides,
  };
}

function renderPage(searchPath = "") {
  const { hook } = memoryLocation({ path: "/admin/returns", searchPath });
  return render(React.createElement(WouterRouter, { hook, children: React.createElement(ReturnsPage) }));
}

beforeEach(() => {
  mocks.adminJson.mockReset();
});
afterEach(cleanup);

describe("ReturnsPage paging and search (#354)", () => {
  it("requests paginated results, renders total count and pagination links across pages", async () => {
    mocks.adminJson.mockImplementation(async (url: string) => {
      const qs = new URL(url, "http://local").searchParams;
      if (qs.get("offset") === "25") {
        return { items: [makeReturn(26, { source: "order", sale_id: null, sale_number: null, order_id: "ord-26", order_number: 1026 })], total: 26 };
      }
      return { items: Array.from({ length: 25 }, (_, i) => makeReturn(i + 1)), total: 26 };
    });

    renderPage();
    await screen.findByText("Return #101");
    expect(String(mocks.adminJson.mock.calls[0][0])).toContain("limit=25");
    expect(String(mocks.adminJson.mock.calls[0][0])).toContain("offset=0");
    expect(String(mocks.adminJson.mock.calls[0][0])).toContain("status=needs_owner");
    expect(screen.getByText("26 total")).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: "Next page" }));
    await waitFor(() => {
      expect(mocks.adminJson.mock.calls.some((c) => String(c[0]).includes("offset=25"))).toBe(true);
    });
    expect(screen.getByText("Return #126")).toBeTruthy();
    expect(screen.getByText(/Order #1026/)).toBeTruthy();
  });

  it("debounces search input, queries q, and renders search empty state", async () => {
    mocks.adminJson.mockImplementation(async (url: string) => {
      const qs = new URL(url, "http://local").searchParams;
      if (qs.get("q") === "9999") return { items: [], total: 0 };
      if (qs.get("q") === "#125") return { items: [makeReturn(1, { sale_number: 125 })], total: 1 };
      return { items: [makeReturn(1)], total: 1 };
    });

    renderPage();
    await screen.findByText("Return #101");

    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "#125" } });
    await waitFor(() => {
      expect(mocks.adminJson.mock.calls.some((c) => String(c[0]).includes("q=%23125"))).toBe(true);
    });
    expect(screen.getByText('1 result for "#125"')).toBeTruthy();

    fireEvent.change(input, { target: { value: "9999" } });
    await waitFor(() => {
      expect(mocks.adminJson.mock.calls.some((c) => String(c[0]).includes("q=9999"))).toBe(true);
    });
    await screen.findByText('No returns found for "9999".');
  });

  it("search finds a posted return while the Gözləyən tab is open", async () => {
    mocks.adminJson.mockImplementation(async (url: string) => {
      const qs = new URL(url, "http://local").searchParams;
      if (qs.get("q") === "#125" && !qs.has("status")) {
        return { items: [makeReturn(9, { status: "posted", sale_number: 125 })], total: 1 };
      }
      if (qs.get("status") === "needs_owner" && !qs.has("q")) {
        return { items: [makeReturn(1, { status: "needs_owner" })], total: 1 };
      }
      return { items: [], total: 0 };
    });

    renderPage();
    await screen.findByText("Return #101");
    expect(screen.getByRole("button", { name: "Awaiting approval" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "#125" } });
    await screen.findByText("Return #109");
    const searchCall = mocks.adminJson.mock.calls.find((c) => String(c[0]).includes("q=%23125"));
    expect(searchCall).toBeTruthy();
    expect(new URL(String(searchCall![0]), "http://local").searchParams.has("status")).toBe(false);
    expect(screen.getByRole("button", { name: "All" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/Till receipt #125/)).toBeTruthy();
    expect(screen.getAllByText("Done").length).toBeGreaterThanOrEqual(2);
  });

  it("a search started on an explicit tab from the URL also spans every status", async () => {
    mocks.adminJson.mockImplementation(async (url: string) => {
      const qs = new URL(url, "http://local").searchParams;
      if (qs.get("q") === "#125" && !qs.has("status")) {
        return { items: [makeReturn(9, { status: "posted", sale_number: 125 })], total: 1 };
      }
      return { items: [makeReturn(1, { status: "rejected" })], total: 1 };
    });

    renderPage("status=rejected");
    await screen.findByText("Return #101");
    expect(String(mocks.adminJson.mock.calls[0][0])).toContain("status=rejected");

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "#125" } });
    await screen.findByText("Return #109");
    expect(screen.getByRole("button", { name: "All" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("clearing a search goes back to the tab the search moved away from (#909)", async () => {
    mocks.adminJson.mockImplementation(async (url: string) => {
      const qs = new URL(url, "http://local").searchParams;
      if (qs.get("q") === "#125") return { items: [makeReturn(9, { status: "posted", sale_number: 125 })], total: 1 };
      if (qs.get("status") === "rejected") return { items: [makeReturn(3, { status: "rejected" })], total: 1 };
      return { items: [makeReturn(1)], total: 1 };
    });

    renderPage("status=rejected");
    await screen.findByText("Return #103");
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "#125" } });
    await screen.findByText("Return #109");
    expect(screen.getByRole("button", { name: "All" }).getAttribute("aria-pressed")).toBe("true");

    mocks.adminJson.mockClear();
    fireEvent.change(input, { target: { value: "" } });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Rejected" }).getAttribute("aria-pressed")).toBe("true");
    });
    await screen.findByText("Return #103");
    expect(mocks.adminJson.mock.calls.some((c) => String(c[0]).includes("status=rejected"))).toBe(true);
  });

  it("a tab picked during a search stays when the search is cleared (#909)", async () => {
    mocks.adminJson.mockImplementation(async () => ({ items: [makeReturn(1, { status: "posted" })], total: 1 }));

    renderPage("status=rejected");
    await screen.findByText("Return #101");
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "#125" } });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "All" }).getAttribute("aria-pressed")).toBe("true");
    });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Done" }).getAttribute("aria-pressed")).toBe("true");
    });

    fireEvent.change(input, { target: { value: "" } });
    await waitFor(() => {
      expect(mocks.adminJson.mock.calls.some((c) => !String(c[0]).includes("q=") && String(c[0]).includes("status=posted"))).toBe(true);
    });
    expect(screen.getByRole("button", { name: "Done" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("persists selected status tab and page in the URL across reloads", async () => {
    mocks.adminJson.mockImplementation(async (url: string) => {
      const qs = new URL(url, "http://local").searchParams;
      if (qs.get("status") === "posted" && qs.get("offset") === "25") {
        return { items: [makeReturn(30, { status: "posted" })], total: 30 };
      }
      return { items: [makeReturn(1)], total: 1 };
    });

    renderPage("status=posted&page=2");
    await screen.findByText("Return #130");
    expect(screen.getByRole("button", { name: "Done" }).getAttribute("aria-pressed")).toBe("true");
    expect(String(mocks.adminJson.mock.calls[0][0])).toContain("status=posted");
    expect(String(mocks.adminJson.mock.calls[0][0])).toContain("offset=25");
  });

  it("switches status tabs to All and shows error notice on failed load", async () => {
    mocks.adminJson
      .mockResolvedValueOnce({ items: [makeReturn(1)], total: 1 })
      .mockRejectedValueOnce(new Error("boom"));

    renderPage();
    await screen.findByText("Return #101");

    fireEvent.click(screen.getByRole("button", { name: "All" }));
    await waitFor(() => {
      expect(mocks.adminJson.mock.calls.some((c) => !String(c[0]).includes("status="))).toBe(true);
    });
    await screen.findByText("Could not load the returns. Try again.");
  });
});
