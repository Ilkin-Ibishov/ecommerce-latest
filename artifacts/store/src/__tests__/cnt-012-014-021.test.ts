// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
  supabaseFromSpy: vi.fn(),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ from: mocks.supabaseFromSpy }),
}));
vi.mock("@/lib/admin-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/admin-fetch")>()),
  adminFetch: mocks.adminFetchSpy,
}));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
import AuditPage from "@/pages/admin/AuditPage";
import SettingsPage from "@/pages/admin/SettingsPage";
import { DEFAULT_SETTINGS } from "@/lib/settings/context";

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CNT-012, CNT-014 & CNT-021", () => {
  it("CNT-012: AuditPage shows each line as a sentence; its detail names the action, links the target and lists the changes", async () => {
    const chain = {
      select: () => chain,
      order: () => chain,
      eq: () => chain,
      in: () => chain,
      ilike: () => chain,
      range: async () => ({
        data: [
          {
            id: "log-1",
            created_at: "2026-12-06T12:00:00Z",
            action: "create_product",
            entity: "stocktake",
            entity_id: "st-99",
            changes: { slug: "widget-x", price: 42, sku: "W-1" },
            users: { full_name: "Ada" },
          },
        ],
        count: 1,
        error: null,
      }),
    };
    mocks.supabaseFromSpy.mockReturnValue(chain);
    const loc = memoryLocation({ path: "/admin/audit", record: true });
    render(React.createElement(Router, { hook: loc.hook, searchHook: loc.searchHook, children: React.createElement(AuditPage) }));

    // Redesign: the feed shows a sentence (the mock t() echoes keys) and the first change, never a code or an id.
    const entry = await screen.findByRole("button", { name: /Admin\.AuditSentences/ });
    expect(screen.queryByText("st-99")).toBeNull();
    fireEvent.click(entry);
    await waitFor(() => expect(screen.getAllByText("Admin.Audit.actions.create_product").length).toBeGreaterThanOrEqual(1));
    const open = screen.getByRole("link", { name: "Admin.AuditFeed.open" });
    expect(open.getAttribute("href")).toBe("/admin/stocktakes/st-99/review");
    expect(screen.getByText("widget-x")).toBeTruthy();
  });

  it("CNT-014: SettingsPage uploads logo and favicon via multipart FormData and updates previews", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(DEFAULT_SETTINGS), { status: 200 })));
    mocks.adminFetchSpy
      .mockResolvedValueOnce(new Response(JSON.stringify({ url: "https://cdn.example.com/logo.png" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ url: "https://cdn.example.com/fav.png" }), { status: 200 }));

    render(React.createElement(SettingsPage));
    const logoInput = await screen.findByLabelText("Admin.Settings.logoLabel");
    const faviconInput = screen.getByLabelText("Admin.Settings.faviconLabel");

    const logoFile = new File([new Uint8Array([1, 2, 3])], "logo.png", { type: "image/png" });
    fireEvent.change(logoInput, { target: { files: [logoFile] } });
    await waitFor(() => expect(screen.getByAltText("Admin.Settings.logoLabel").getAttribute("src")).toBe("https://cdn.example.com/logo.png"));

    const favFile = new File([new Uint8Array([4, 5, 6])], "fav.png", { type: "image/png" });
    fireEvent.change(faviconInput, { target: { files: [favFile] } });
    await waitFor(() => expect(screen.getByAltText("Admin.Settings.faviconLabel").getAttribute("src")).toBe("https://cdn.example.com/fav.png"));

    expect(mocks.adminFetchSpy).toHaveBeenNthCalledWith(1, "/api/site-settings/upload/logo", expect.objectContaining({ method: "POST" }));
    expect(mocks.adminFetchSpy.mock.calls[0]?.[1]?.body).toBeInstanceOf(FormData);
    expect(mocks.adminFetchSpy).toHaveBeenNthCalledWith(2, "/api/site-settings/upload/favicon", expect.objectContaining({ method: "POST" }));
  });
});
