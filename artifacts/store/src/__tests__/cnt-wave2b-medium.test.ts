// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { withStoreEq } from "./helpers/store-scope-mock";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
  writeAuditSpy: vi.fn(),
  adminFetchSpy: vi.fn(),
  adminJsonSpy: vi.fn(),
  supabaseFromSpy: vi.fn(),
}));

vi.mock("../../../api-server/src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.admin = mocks.mockAdmin;
    req.user = { id: "admin-1" };
    next();
  },
}));
vi.mock("../../../api-server/src/middlewares/platformStatus", () => ({
  platformStatus: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../../api-server/src/lib/audit", () => ({ writeAudit: mocks.writeAuditSpy }));
vi.mock("../../../api-server/src/lib/supabase", () => ({ getAdminSupabase: () => mocks.mockAdmin }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ from: mocks.supabaseFromSpy }) }));
vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetchSpy, adminJson: mocks.adminJsonSpy }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));

import adminBannersRouter from "../../../api-server/src/routes/admin/banners";
import publicBannersRouter from "../../../api-server/src/routes/banners";
import adminCommentsRouter from "../../../api-server/src/routes/admin/comments";
import adminSettingsRouter from "../../../api-server/src/routes/admin/settings";
import BannersPage, { isSafeBannerUrl } from "@/pages/admin/BannersPage";
import CommentsPage from "@/pages/admin/CommentsPage";
import AuditPage, { toLocalStartOfDayIso, toLocalEndOfDayIso, KNOWN_AUDIT_ACTIONS } from "@/pages/admin/AuditPage";
import SettingsPage from "@/pages/admin/SettingsPage";
import { validateSettings } from "@/pages/admin/settings/validate-settings";
import { DEFAULT_SETTINGS } from "@/lib/settings/context";

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: () => void) => unknown }> };
}

async function invoke(router: unknown, method: string, routePath: string, opts: { params?: Record<string, string>; body?: Record<string, unknown> } = {}) {
  const layer = ((router as { stack?: RouteLayer[] }).stack ?? []).find((l) => l.route?.path === routePath && l.route.methods[method]);
  if (!layer?.route) throw new Error(`${method} ${routePath} not found`);
  let status = 200;
  let body: unknown;
  let sent = false;
  const req = { method: method.toUpperCase(), params: opts.params ?? {}, query: {}, body: opts.body ?? {}, headers: {}, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  const res = { status(c: number) { status = c; return this; }, json(p: unknown) { body = p; sent = true; return this; } };
  for (const h of layer.route.stack) {
    if (sent) break;
    let advanced = false;
    await h.handle(req, res, () => { advanced = true; });
    if (!advanced && !sent) break;
  }
  return { status, body: body as Record<string, unknown> };
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("CNT-007: failed writes report errors, not success", () => {
  it("API routes return 500/404 without writing audit rows on DB error or missing id", async () => {
    mocks.mockAdmin = {
      from: () => ({
        update: () => ({ eq: () => ({ select: async () => ({ data: [], error: null }) }) }),
        delete: () => ({ eq: () => ({ select: async () => ({ data: null, error: { code: "XX000", message: "db down" } }) }) }),
        upsert: async () => ({ error: { code: "XX000", message: "db down" } }),
      }),
    };
    expect((await invoke(adminBannersRouter, "patch", "/admin/banners/:id", { params: { id: "b1" }, body: { title: "Sale" } })).status).toBe(404);
    expect((await invoke(adminCommentsRouter, "delete", "/admin/comments/:id", { params: { id: "c1" } })).status).toBe(500);
    expect((await invoke(adminSettingsRouter, "patch", "/admin/settings", { body: { brand_banner_enabled: "true" } })).status).toBe(500);
    expect(mocks.writeAuditSpy).not.toHaveBeenCalled();
  });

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
    mocks.supabaseFromSpy.mockReturnValue({
      select: () => ({ order: async () => ({ data: [{ id: "b1", title: "Hero", subtitle: "", image_url: "", cta_text: "", cta_url: "", sort_order: 0, active: true }], error: null }) }),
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
      select: () => chain, order: () => chain, eq: () => chain,
      gte: (...a: unknown[]) => { gteSpy(...a); return chain; },
      lte: (...a: unknown[]) => { lteSpy(...a); return chain; },
      range: async () => ({ data: null, count: 0, error: { message: "Audit query failed" } }),
    };
    mocks.supabaseFromSpy.mockReturnValue(chain);
    const loc = memoryLocation({ path: "/admin/audit?from=2026-12-05&to=2026-12-05", record: true });
    render(React.createElement(Router, { hook: loc.hook, searchHook: loc.searchHook }, React.createElement(AuditPage)));
    expect((await screen.findByRole("alert")).textContent).toContain("Audit query failed");
    expect(mocks.supabaseFromSpy).toHaveBeenCalledTimes(1);
    expect(gteSpy).toHaveBeenCalledWith("created_at", toLocalStartOfDayIso("2026-12-05"));
    expect(lteSpy).toHaveBeenCalledWith("created_at", toLocalEndOfDayIso("2026-12-05"));
    expect(toLocalStartOfDayIso("2026-12-05")).toBe(new Date(2026, 11, 5, 0, 0, 0, 0).toISOString());
    expect(toLocalEndOfDayIso("2026-12-05")).toBe(new Date(2026, 11, 5, 23, 59, 59, 999).toISOString());
    expect(KNOWN_AUDIT_ACTIONS).toContain("update_settings");
  });
});

describe("CNT-013: banner cta_url validation and storefront relative path routing", () => {
  it("rejects dangerous schemes and protocol-relative URLs on API and UI, and normalizes /products for storefront", async () => {
    for (const bad of ["javascript:alert(1)", "data:text/html,hi", "vbscript:msgbox(1)", "//evil.example"]) {
      expect(isSafeBannerUrl(bad)).toBe(false);
      expect((await invoke(adminBannersRouter, "post", "/admin/banners", { body: { title: "Ad", cta_url: bad } })).status).toBe(400);
    }
    expect(isSafeBannerUrl("/products")).toBe(true);
    expect(isSafeBannerUrl("https://example.com/sale")).toBe(true);
    mocks.mockAdmin = {
      from: () => ({ select: () => ({ eq: () => withStoreEq({ order: async () => ({ data: [{ id: "1", title: "Promo", cta_url: "/products", sort_order: 1 }], error: null }) }) }) }),
    };
    const res = await invoke(publicBannersRouter, "get", "/banners");
    expect(res.status).toBe(200);
    expect((res.body as unknown as Array<{ cta_url: string }>)[0].cta_url).toBe("products");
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
