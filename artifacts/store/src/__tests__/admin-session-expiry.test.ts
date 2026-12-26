// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup, act } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";

type AuthCallback = (event: string, session: unknown) => void;

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getUser: vi.fn(),
  signOut: vi.fn(),
  onAuthStateChange: vi.fn(),
  unsubscribe: vi.fn(),
  from: vi.fn(),
  fetchMock: vi.fn(),
  authCallback: null as AuthCallback | null,
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      getSession: mocks.getSession,
      getUser: mocks.getUser,
      signOut: mocks.signOut,
      onAuthStateChange: (cb: AuthCallback) => {
        mocks.authCallback = cb;
        mocks.onAuthStateChange(cb);
        return { data: { subscription: { unsubscribe: mocks.unsubscribe } } };
      },
    },
    from: mocks.from,
  }),
  isSupabaseConfigured: () => true,
}));

vi.mock("@/components/auth/LoginModal", () => ({ LoginModal: () => null }));
vi.mock("@/components/admin/LocaleSwitcher", () => ({ LocaleSwitcher: () => null }));

import { ADMIN_UNAUTHORIZED_EVENT } from "@/lib/admin-fetch";
import AdminLayout from "@/pages/admin/AdminLayout";

const h = React.createElement;

function mockRoleResult(data: { role: string } | null, error: { code?: string; message?: string } | null = null) {
  mocks.from.mockReturnValue({
    select: () => ({
      eq: () => ({
        single: () => Promise.resolve({ data, error }),
      }),
    }),
  });
}

beforeAll(async () => {
  await import("@/pages/admin/admin-layout/AdminAuthedShell");
}, 30_000);

beforeEach(() => {
  // These assertions use English copy; the admin default locale is Azerbaijani.
  localStorage.setItem("admin-locale", "en");
  vi.clearAllMocks();
  mocks.authCallback = null;
  mocks.signOut.mockResolvedValue({ error: null });
  mocks.getSession.mockResolvedValue({ data: { session: { access_token: "tok-123" } } });
  mocks.getUser.mockResolvedValue({ data: { user: { id: "admin-1" } }, error: null });
  mockRoleResult({ role: "admin" });

  mocks.fetchMock.mockImplementation(async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/bootstrap/status")) {
      return new Response(JSON.stringify({ available: false }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.includes("/admin/inbox/count")) {
      return new Response(JSON.stringify({ count: 0 }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.includes("/admin/me")) {
      // #541: the owner's session (rbac-v1.md §13.1).
      return new Response(JSON.stringify({ role: "admin", user_id: "admin-1", store_role: null, permissions: [], features: { role_editor: false } }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", mocks.fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("SHL-007: AdminLayout auth subscription, role states, and resilient logout", () => {
  it("switches to sign-in screen without reload when onAuthStateChange emits SIGNED_OUT", async () => {
    const { hook } = memoryLocation({ path: "/admin" });
    render(h(WouterRouter, { hook, children: h(AdminLayout, null, h("div", { "data-testid": "admin-child" }, "Dashboard Body")) }));

    await waitFor(
      () => {
        expect(screen.getByTestId("admin-child")).toBeTruthy();
      },
      { timeout: 5000 },
    );

    act(() => {
      mocks.authCallback?.("SIGNED_OUT", null);
    });

    await waitFor(() => {
      expect(screen.queryByTestId("admin-child")).toBeNull();
      expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
    });
  });

  it("switches to sign-in screen when ADMIN_UNAUTHORIZED_EVENT fires", async () => {
    const { hook } = memoryLocation({ path: "/admin" });
    render(h(WouterRouter, { hook, children: h(AdminLayout, null, h("div", { "data-testid": "admin-child" }, "Dashboard Body")) }));

    await waitFor(
      () => {
        expect(screen.getByTestId("admin-child")).toBeTruthy();
      },
      { timeout: 5000 },
    );

    act(() => {
      window.dispatchEvent(new CustomEvent(ADMIN_UNAUTHORIZED_EVENT));
    });

    await waitFor(() => {
      expect(screen.queryByTestId("admin-child")).toBeNull();
      expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
      expect(screen.getByText("Session ended. Please sign in again for security.")).toBeTruthy();
    });
  });

  it("distinguishes signed-in customer (offers Sign Out) from failed role query (offers Retry)", async () => {
    mockRoleResult({ role: "customer" });
    const { hook } = memoryLocation({ path: "/admin" });
    const first = render(h(WouterRouter, { hook, children: h(AdminLayout, null, h("div", null, "Body")) }));

    await waitFor(() => {
      expect(screen.getByText("This section is for administrators only")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Sign Out" })).toBeTruthy();
    });
    first.unmount();

    mockRoleResult(null, { code: "500", message: "connection lost" });
    render(h(WouterRouter, { hook, children: h(AdminLayout, null, h("div", null, "Body")) }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    });
  });

  it("Sign Out still clears Supabase session when API is unreachable", async () => {
    mocks.fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    const { hook } = memoryLocation({ path: "/admin" });
    render(h(WouterRouter, { hook, children: h(AdminLayout, null, h("div", { "data-testid": "admin-child" }, "Dashboard Body")) }));

    await waitFor(
      () => {
        expect(screen.getByTestId("admin-child")).toBeTruthy();
      },
      { timeout: 5000 },
    );

    const accountTrigger = document.querySelector("#admin-sidebar button[aria-haspopup='menu']") as HTMLButtonElement;
    expect(accountTrigger).toBeTruthy();
    fireEvent.click(accountTrigger);

    const signOutButton = screen.getByRole("menuitem", { name: /Sign Out/i });
    fireEvent.click(signOutButton);

    await waitFor(() => {
      expect(mocks.signOut).toHaveBeenCalledTimes(1);
    });
  });

  it("skips auth.getUser() and runs selectUserRole + /admin/me in parallel when getSession returns user + token", async () => {
    mocks.getSession.mockResolvedValue({ data: { session: { access_token: "tok-fast", user: { id: "admin-fast" } } } });
    const events: string[] = [];
    let resolveRole!: (v: unknown) => void;
    let resolveMe!: (v: Response) => void;

    mocks.from.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: () => {
            events.push("role:start");
            return new Promise((resolve) => {
              resolveRole = resolve;
            });
          },
        }),
      }),
    });
    mocks.fetchMock.mockImplementation((input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("/admin/me")) {
        events.push("me:start");
        return new Promise<Response>((resolve) => {
          resolveMe = resolve;
        });
      }
      if (url.includes("/admin/inbox/count")) {
        return Promise.resolve(new Response(JSON.stringify({ count: 0 }), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    });

    const { hook } = memoryLocation({ path: "/admin" });
    render(h(WouterRouter, { hook, children: h(AdminLayout, null, h("div", { "data-testid": "admin-child" }, "Dashboard Body")) }));

    await waitFor(() => {
      expect(events).toEqual(["role:start", "me:start"]);
    });
    expect(mocks.getUser).not.toHaveBeenCalled();

    resolveRole({ data: { role: "admin" }, error: null });
    resolveMe(
      new Response(
        JSON.stringify({ role: "admin", user_id: "admin-fast", store_role: null, permissions: [], features: { role_editor: false } }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    await waitFor(() => {
      expect(screen.getByTestId("admin-child")).toBeTruthy();
    });
  });
});
