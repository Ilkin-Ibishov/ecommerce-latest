// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import React, { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, fireEvent, waitFor, screen, cleanup, act } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  signOut: vi.fn(),
  from: vi.fn(),
  fetchMock: vi.fn(),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: "tok" } } }),
      getUser: mocks.getUser,
      signOut: mocks.signOut,
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
    from: mocks.from,
  }),
  isSupabaseConfigured: () => true,
}));

vi.mock("@/components/design/DesignScope", () => ({ DesignScope: () => null }));
vi.mock("@/components/admin/PlanBanner", () => ({ PlanBanner: () => null }));
vi.mock("@/components/admin/LocaleSwitcher", () => ({ LocaleSwitcher: () => null }));
vi.mock("@/pages/admin/admin-layout/CommandPalette", () => ({ CommandPalette: () => null }));
vi.mock("@/pages/admin/admin-layout/PlusSheet", () => ({ PlusSheet: () => null }));
vi.mock("@/pages/admin/admin-layout/NotificationBell", () => ({ NotificationBell: () => null }));
vi.mock("@/pages/admin/admin-layout/ModuleHeader", () => ({ ModuleHeader: () => null }));
vi.mock("@/pages/admin/admin-layout/AdminBottomNav", () => ({ AdminBottomNav: () => null }));
vi.mock("@/pages/admin/admin-layout/AdminTopBar", () => ({ AdminTopBar: () => null }));
vi.mock("@/pages/admin/admin-layout/AdminSidebar", () => ({
  AdminSidebar: ({ setAdminLocale }: { setAdminLocale: (l: string) => void }) =>
    React.createElement("button", { type: "button", onClick: () => setAdminLocale("ru") }, "Switch to RU"),
}));

import { ADMIN_UNAUTHORIZED_EVENT } from "@/lib/admin-fetch";
import AdminLayout from "@/pages/admin/AdminLayout";
import { useAdminSession } from "@/pages/admin/admin-layout/useAdminSession";

const h = React.createElement;

beforeAll(async () => {
  await import("@/pages/admin/admin-layout/AdminAuthedShell");
}, 30_000);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem("admin-locale", "az");
  mocks.signOut.mockResolvedValue({ error: null });
  mocks.getUser.mockResolvedValue({ data: { user: { id: "admin-1" } }, error: null });
  mocks.from.mockReturnValue({
    select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: { role: "admin" }, error: null }) }) }),
  });
  mocks.fetchMock.mockImplementation(async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/admin/me")) {
      return new Response(JSON.stringify({ role: "admin", user_id: "admin-1", store_role: null, permissions: [], features: { role_editor: false } }), { status: 200 });
    }
    return new Response(JSON.stringify({ count: 0 }), { status: 200 });
  });
  vi.stubGlobal("fetch", mocks.fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Admin cache isolation and locale switch stability", () => {
  it("keeps AdminAuthedShell mounted when switching adminLocale so unsaved form state is preserved", async () => {
    function DraftProbe() {
      const [draft, setDraft] = useState("unsaved-note");
      return h("input", {
        "data-testid": "draft-input",
        value: draft,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => setDraft(e.target.value),
      });
    }

    const { hook } = memoryLocation({ path: "/admin" });
    render(h(WouterRouter, { hook, children: h(AdminLayout, null, h(DraftProbe)) }));

    const input = (await screen.findByTestId("draft-input", {}, { timeout: 5000 })) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "edited-before-locale-switch" } });
    fireEvent.click(screen.getByRole("button", { name: "Switch to RU" }));

    await waitFor(() => {
      expect(localStorage.getItem("admin-locale")).toBe("az"); // handled by AdminAccountMenu in prod; shell stayed mounted
      expect((screen.getByTestId("draft-input") as HTMLInputElement).value).toBe("edited-before-locale-switch");
    });
  });

  it("removes cached ['admin'] queries on ADMIN_UNAUTHORIZED_EVENT and handleSignOut", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(["admin", "dashboard", "summary", "store-1", "admin-1"], { revenue: 999 });
    qc.setQueryData(["storefront", "public"], { ok: true });

    function SessionProbe() {
      const s = useAdminSession();
      return h("button", { type: "button", onClick: () => void s.handleSignOut(null) }, "DoSignOut");
    }

    render(h(QueryClientProvider, { client: qc, children: h(SessionProbe) }));
    expect(qc.getQueryData(["admin", "dashboard", "summary", "store-1", "admin-1"])).toBeTruthy();

    act(() => {
      window.dispatchEvent(new CustomEvent(ADMIN_UNAUTHORIZED_EVENT));
    });
    expect(qc.getQueryData(["admin", "dashboard", "summary", "store-1", "admin-1"])).toBeUndefined();
    expect(qc.getQueryData(["storefront", "public"])).toEqual({ ok: true });

    qc.setQueryData(["admin", "dashboard", "today-sales", "store-1", "admin-1"], { today: 50 });
    fireEvent.click(screen.getByRole("button", { name: "DoSignOut" }));
    await waitFor(() => {
      expect(qc.getQueryData(["admin", "dashboard", "today-sales", "store-1", "admin-1"])).toBeUndefined();
    });
  });
});
