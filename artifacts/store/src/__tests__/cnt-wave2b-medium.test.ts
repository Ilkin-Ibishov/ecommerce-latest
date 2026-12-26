// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
  adminJsonSpy: vi.fn(),
  supabaseFromSpy: vi.fn(),
}));

// #541: these screens follow permissions; the tests render them as the owner.
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor("admin") }; });
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ from: mocks.supabaseFromSpy }) }));
vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetchSpy, adminJson: mocks.adminJsonSpy }));
vi.mock("@/lib/i18n/context");

import BannersPage from "@/pages/admin/BannersPage";
import { isSafeBannerUrl } from "@workspace/common";
import CommentsPage from "@/pages/admin/CommentsPage";
import AuditPage, { toLocalStartOfDayIso, toLocalEndOfDayIso, KNOWN_AUDIT_ACTIONS } from "@/pages/admin/AuditPage";
import SettingsPage from "@/pages/admin/SettingsPage";
import { validateSettings } from "@/pages/admin/settings/validate-settings";
import { DEFAULT_SETTINGS } from "@/lib/settings/context";

beforeEach(() => vi.clearAllMocks());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("CNT-007: failed writes report errors, not success", () => {
  it("CommentsPage & BannersPage show visible error and preserve state when write fails", async () => {
    // S12c: the page reads reviews from GET /admin/comments; the second call is the failed approve.
    mocks.adminJsonSpy
      .mockResolvedValueOnce({ items: [{ id: "c1", content: "Nice!", rating: null, approved: false, moderated_at: null, created_at: "2026-01-01T00:00:00Z", users: { full_name: "Ali" }, products: { slug: "p1", product_translations: [] } }], total: 1 })
      .mockRejectedValueOnce(new Error("Write failed"));
    render(React.createElement(CommentsPage));
    await screen.findByText("Nice!");
    fireEvent.click(screen.getByTitle("Admin.Comments.approve"));
    expect((await screen.findByRole("alert")).textContent).toContain("Write failed");
    expect(screen.getByText("Admin.Comments.tabPending (1)")).toBeTruthy();

    cleanup();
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
            order: async () => ({ data: [{ id: "b1", title: "Hero", subtitle: "", image_url: "", cta_text: "", cta_url: "", sort_order: 0, active: true }], error: null }),
          }),
        }),
      };
    });
    mocks.adminJsonSpy.mockRejectedValueOnce(new Error("Toggle failed"));
    render(React.createElement(BannersPage));
    await screen.findByText("Hero");
    fireEvent.click(screen.getByTitle("Admin.Banners.deactivate"));
    expect((await screen.findByRole("alert")).textContent).toContain("Toggle failed");
  });
});

describe("CNT-011: AuditPage action list, local day boundaries, and error state", () => {
  it("populates action dropdown from curated list without full-table scan and applies local day ISO bounds", async () => {
    const gteSpy = vi.fn();
    const lteSpy = vi.fn();
    const chain = {
      select: () => chain, order: () => chain, eq: () => chain, in: () => chain,
      gte: (...a: unknown[]) => { gteSpy(...a); return chain; },
      lte: (...a: unknown[]) => { lteSpy(...a); return chain; },
      range: async () => ({ data: null, count: 0, error: { message: "Audit query failed" } }),
    };
    mocks.supabaseFromSpy.mockReturnValue(chain);
    const loc = memoryLocation({ path: "/admin/audit?from=2026-12-05&to=2026-12-05", record: true });
    render(React.createElement(Router, { hook: loc.hook, searchHook: loc.searchHook, children: React.createElement(AuditPage) }));
    // Redesign: the owner sees a plain error with a retry, not the database message.
    expect((await screen.findByRole("alert")).textContent).toContain("Admin.AuditFeed.errorTitle");
    expect(screen.getByRole("button", { name: "Admin.AuditFeed.retry" })).toBeTruthy();
    // One query for the feed and one for an open Satio support visit; never a scan of the whole table.
    expect(mocks.supabaseFromSpy).toHaveBeenCalledTimes(2);
    expect(gteSpy).toHaveBeenCalledWith("created_at", toLocalStartOfDayIso("2026-12-05"));
    expect(lteSpy).toHaveBeenCalledWith("created_at", toLocalEndOfDayIso("2026-12-05"));
    expect(toLocalStartOfDayIso("2026-12-05")).toBe(new Date(2026, 11, 5, 0, 0, 0, 0).toISOString());
    expect(toLocalEndOfDayIso("2026-12-05")).toBe(new Date(2026, 11, 5, 23, 59, 59, 999).toISOString());
    expect(KNOWN_AUDIT_ACTIONS).toContain("update_settings");
  });
});

describe("CNT-013: banner cta_url validation on storefront", () => {
  it("rejects dangerous schemes and protocol-relative URLs and accepts relative/HTTPS paths", () => {
    for (const bad of ["javascript:alert(1)", "data:text/html,hi", "vbscript:msgbox(1)", "//evil.example"]) {
      expect(isSafeBannerUrl(bad)).toBe(false);
    }
    expect(isSafeBannerUrl("/products")).toBe(true);
    expect(isSafeBannerUrl("https://example.com/sale")).toBe(true);
  });
});

describe("CNT-015: SettingsPage validation, color guard, and server 400 details", () => {
  it("allows spaced phone numbers, switches to Identity on phone error, rejects cleared colors, and surfaces server 400 details", async () => {
    expect(validateSettings({ ...DEFAULT_SETTINGS, contact: { ...DEFAULT_SETTINGS.contact, phone: "+994 50 123 45 67" } })).toEqual({});
    const loaded = { ...DEFAULT_SETTINGS, contact: { ...DEFAULT_SETTINGS.contact, phone: "bad-phone" } };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(loaded), { status: 200 })));
    const { container } = render(React.createElement(SettingsPage));
    await screen.findByText("Admin.Settings.saveChanges");
    fireEvent.click(screen.getByText("Admin.Settings.tabDelivery"));
    fireEvent.click(screen.getByText("Admin.Settings.saveChanges"));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("Admin.Settings.v_phoneChars");
      expect(container.querySelector('[data-field="phone"]')).toBeTruthy();
    });
    fireEvent.click(screen.getByText("Admin.Settings.tabBranding"));
    const primaryInput = screen.getByLabelText("Admin.Settings.color_primary") as HTMLInputElement;
    fireEvent.change(primaryInput, { target: { value: "" } });
    fireEvent.click(screen.getByText("Admin.Settings.saveChanges"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Admin.Settings.invalidHexColor"));
    fireEvent.change(primaryInput, { target: { value: "112233" } });
    fireEvent.click(screen.getByText("Admin.Settings.tabIdentity"));
    fireEvent.change(container.querySelector('[data-field="phone"] input')!, { target: { value: "+994 50 123 45 67" } });
    mocks.adminFetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Validation failed", details: { free_delivery_threshold_azn: "must be > 0" } }), { status: 400 }),
    );
    fireEvent.click(screen.getByText("Admin.Settings.saveChanges"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("free_delivery_threshold_azn"));
  });
});
