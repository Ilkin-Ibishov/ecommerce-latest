// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, waitFor, screen, cleanup, act } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { PERMISSIONS } from "@workspace/common";
import { accessFromSession, legacyAccess, SELLER_PERMISSIONS } from "@/lib/admin-access";

/** #541 (rbac-v1.md §9.5, §13.1): GET /admin/me drives the menu; 404 keeps today's panel; focus and navigation refresh. */
const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  from: vi.fn(),
  me: { status: 200, body: null as unknown },
  meCalls: 0,
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: { access_token: "tok" } } }),
      getUser: mocks.getUser,
      signOut: async () => ({ error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    from: mocks.from,
  }),
  isSupabaseConfigured: () => true,
}));
vi.mock("@/components/auth/LoginModal", () => ({ LoginModal: () => null }));
vi.mock("@/components/admin/LocaleSwitcher", () => ({ LocaleSwitcher: () => null }));

import AdminLayout from "@/pages/admin/AdminLayout";
import { loadAdminAccess } from "@/pages/admin/admin-layout/load-admin-access";

const h = React.createElement;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const session = (permissions: string[]) => ({
  role: "staff", user_id: "u-1", store_role: { id: "r-1", name: "Marketoloq" }, permissions, features: { role_editor: false },
});

beforeAll(async () => {
  await import("@/pages/admin/admin-layout/AdminAuthedShell");
}, 30_000);

beforeEach(() => {
  localStorage.setItem("admin-locale", "en");
  mocks.meCalls = 0;
  mocks.me = { status: 200, body: session(["counter.view", "counter.manage", "stock.view"]) };
  mocks.getUser.mockResolvedValue({ data: { user: { id: "u-1" } }, error: null });
  mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: { role: "staff" }, error: null }) }) }) });
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/admin/me")) {
      mocks.meCalls += 1;
      return json(mocks.me.status, mocks.me.body);
    }
    if (url.includes("/admin/inbox/count")) return json(200, { count: 0 });
    if (url.includes("/admin/inbox")) return json(200, { needs_you: [], events: null, seen_at: null });
    return json(200, {});
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("#541 loadAdminAccess", () => {
  it("maps the answers: 200 → keys, 404 → legacy from users.role, 403 → not on the team, else error", async () => {
    mocks.me = { status: 200, body: session(["coupons.view", "not.a.key"]) };
    const ok = await loadAdminAccess("staff");
    expect(ok.kind === "ok" && ok.access.permissions).toEqual(["coupons.view"]);
    expect(ok.kind === "ok" && ok.access.legacy).toBe(false);
    mocks.me = { status: 404, body: { error: "Not found" } };
    expect(await loadAdminAccess("staff")).toEqual({ kind: "ok", access: legacyAccess("staff") });
    mocks.me = { status: 403, body: { error: "forbidden" } };
    expect(await loadAdminAccess("staff")).toEqual({ kind: "not_team" });
    mocks.me = { status: 500, body: { error: "x" } };
    expect(await loadAdminAccess("staff")).toEqual({ kind: "error" });
  });

  it("reads the session body; the owner holds every key; a legacy seller the Seller keys", () => {
    expect(accessFromSession({ role: "admin", user_id: "o", store_role: null, permissions: [] })?.permissions).toEqual(PERMISSIONS);
    expect(accessFromSession({ role: "courier", permissions: [] })).toBeNull();
    expect(accessFromSession(null)).toBeNull();
    expect(accessFromSession(session(["money.view"]))?.storeRole).toEqual({ id: "r-1", name: "Marketoloq" });
    expect(legacyAccess("staff")).toMatchObject({ role: "staff", legacy: true, permissions: SELLER_PERMISSIONS });
  });
});

describe("#541 AdminLayout follows /admin/me", () => {
  const renderAt = (path: string) => {
    const location = memoryLocation({ path, record: true });
    render(h(WouterRouter, { hook: location.hook, children: h(AdminLayout, null, h("div", { "data-testid": "page" }, "Body")) }));
    return location;
  };
  const menuHas = (name: string) => screen.queryAllByRole("link", { name: new RegExp(`^${name}`) }).length > 0;

  it("a Cashier sees the till, not coupons; after a role change the menu follows on window focus", async () => {
    renderAt("/admin/counter");
    await waitFor(() => expect(screen.getByTestId("page")).toBeTruthy(), { timeout: 5000 });
    expect(menuHas("Counter")).toBe(true);
    expect(menuHas("Customers")).toBe(false);
    expect(screen.getAllByText("Marketoloq").length).toBeGreaterThan(0);

    mocks.me = { status: 200, body: session(["products.view", "coupons.view", "coupons.manage", "storefront.view"]) };
    act(() => { window.dispatchEvent(new Event("focus")); });
    await waitFor(() => expect(menuHas("Customers")).toBe(true), { timeout: 5000 });
    expect(menuHas("Counter")).toBe(false);
    // The till is no longer this role's: the page answers with the not-open screen.
    expect(screen.queryByTestId("page")).toBeNull();
  });

  it("navigation reads /admin/me again", async () => {
    const location = renderAt("/admin/counter");
    await waitFor(() => expect(screen.getByTestId("page")).toBeTruthy(), { timeout: 5000 });
    const before = mocks.meCalls;
    act(() => location.navigate("/admin/counter/sales"));
    await waitFor(() => expect(mocks.meCalls).toBeGreaterThan(before), { timeout: 5000 });
  });

  it("opens the first visible module at /admin, and the empty-role screen for a role with no keys", async () => {
    const location = renderAt("/admin");
    await waitFor(() => expect(location.history.at(-1)).toBe("/admin/counter"), { timeout: 5000 });
    cleanup();
    mocks.me = { status: 200, body: session([]) };
    renderAt("/admin");
    await waitFor(() => expect(screen.getByText("Your role has no permissions yet")).toBeTruthy(), { timeout: 5000 });
  });

  it("against an API without /admin/me (404) a seller keeps today's menu", async () => {
    mocks.me = { status: 404, body: { error: "Not found" } };
    renderAt("/admin/inventory");
    await waitFor(() => expect(screen.getByTestId("page")).toBeTruthy(), { timeout: 5000 });
    expect(menuHas("Counter")).toBe(true);
    expect(screen.queryAllByRole("link", { name: "Goods in" })).toHaveLength(0);
    cleanup();
    renderAt("/admin/receipts");
    await waitFor(() => expect(screen.getByText("This page is not open to your role. Your work is in the menu.")).toBeTruthy(), { timeout: 5000 });
  });
});
