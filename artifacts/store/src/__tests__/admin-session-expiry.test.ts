// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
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

vi.mock("@/components/auth/LoginModal", () => ({
  LoginModal: () => null,
}));

vi.mock("@/components/admin/LocaleSwitcher", () => ({
  LocaleSwitcher: () => null,
}));

import { adminFetch, adminJson, AdminApiError, ADMIN_UNAUTHORIZED_EVENT } from "@/lib/admin-fetch";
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

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authCallback = null;
  mocks.signOut.mockResolvedValue({ error: null });
  mocks.getSession.mockResolvedValue({ data: { session: { access_token: "tok-123" } } });
  mocks.getUser.mockResolvedValue({ data: { user: { id: "admin-1" } }, error: null });
  mockRoleResult({ role: "admin" });

  mocks.fetchMock.mockImplementation(async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/bootstrap/status")) {
      return new Response(JSON.stringify({ available: false }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.includes("/admin/inbox/count")) {
      return new Response(JSON.stringify({ count: 0 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", mocks.fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("SHL-007 & SHL-004: adminFetch / adminJson session & error handling", () => {
  it("omits Authorization header when there is no session token (never sends 'Bearer ')", async () => {
    mocks.getSession.mockResolvedValueOnce({ data: { session: null } });

    await adminFetch("/api/admin/coupons");

    expect(mocks.fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = mocks.fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.get("Authorization")).toBeNull();
  });

  it("triggers supabase.auth.signOut and dispatches ADMIN_UNAUTHORIZED_EVENT on 401", async () => {
    mocks.fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const onUnauthorized = vi.fn();
    window.addEventListener(ADMIN_UNAUTHORIZED_EVENT, onUnauthorized);
    try {
      const res = await adminFetch("/api/admin/coupons");
      expect(res.status).toBe(401);
      expect(mocks.signOut).toHaveBeenCalledTimes(1);
      expect(onUnauthorized).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(ADMIN_UNAUTHORIZED_EVENT, onUnauthorized);
    }
  });

  it("adminJson throws structured AdminApiError on HTML 502 without leaking SyntaxError", async () => {
    mocks.fetchMock.mockResolvedValueOnce(
      new Response("<html><body>502 Bad Gateway</body></html>", {
        status: 502,
        headers: { "Content-Type": "text/html" },
      }),
    );

    await expect(adminJson("/api/admin/coupons")).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof AdminApiError &&
        !(err instanceof SyntaxError) &&
        err.status === 502 &&
        err.message === "Request failed (502)"
      );
    });
  });
});

describe("SHL-007: AdminLayout auth subscription, role states, and resilient logout", () => {
  it("switches to sign-in screen without reload when onAuthStateChange emits SIGNED_OUT", async () => {
    const { hook } = memoryLocation({ path: "/admin" });
    render(
      h(
        WouterRouter,
        { hook },
        h(AdminLayout, null, h("div", { "data-testid": "admin-child" }, "Dashboard Body")),
      ),
    );

    await waitFor(() => {
      expect(screen.getByTestId("admin-child")).toBeTruthy();
    });

    // Simulate sign-out in another browser tab.
    act(() => {
      mocks.authCallback?.("SIGNED_OUT", null);
    });

    await waitFor(() => {
      expect(screen.queryByTestId("admin-child")).toBeNull();
      expect(screen.getByText("Admin Access Required")).toBeTruthy();
    });
  });

  it("switches to sign-in screen when ADMIN_UNAUTHORIZED_EVENT fires", async () => {
    const { hook } = memoryLocation({ path: "/admin" });
    render(
      h(
        WouterRouter,
        { hook },
        h(AdminLayout, null, h("div", { "data-testid": "admin-child" }, "Dashboard Body")),
      ),
    );

    await waitFor(() => {
      expect(screen.getByTestId("admin-child")).toBeTruthy();
    });

    act(() => {
      window.dispatchEvent(new CustomEvent(ADMIN_UNAUTHORIZED_EVENT));
    });

    await waitFor(() => {
      expect(screen.queryByTestId("admin-child")).toBeNull();
      expect(screen.getByText("Admin Access Required")).toBeTruthy();
    });
  });

  it("distinguishes signed-in customer (offers Sign Out) from failed role query (offers Retry)", async () => {
    // 1. Customer signed in
    mockRoleResult({ role: "customer" });
    const { hook } = memoryLocation({ path: "/admin" });
    const first = render(h(WouterRouter, { hook }, h(AdminLayout, null, h("div", null, "Body"))));

    await waitFor(() => {
      expect(screen.getByText("This section is for administrators only")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Sign Out" })).toBeTruthy();
    });
    first.unmount();

    // 2. Role query fails with DB/network error
    mockRoleResult(null, { code: "500", message: "connection lost" });
    render(h(WouterRouter, { hook }, h(AdminLayout, null, h("div", null, "Body"))));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    });
  });

  it("Sign Out still clears Supabase session when API is unreachable", async () => {
    // Reject all network fetches (simulating API server down).
    mocks.fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    const { hook } = memoryLocation({ path: "/admin" });
    render(
      h(
        WouterRouter,
        { hook },
        h(AdminLayout, null, h("div", { "data-testid": "admin-child" }, "Dashboard Body")),
      ),
    );

    await waitFor(() => {
      expect(screen.getByTestId("admin-child")).toBeTruthy();
    });

    const signOutButtons = screen.getAllByRole("button", { name: /Sign Out/i });
    fireEvent.click(signOutButtons[0]);

    await waitFor(() => {
      expect(mocks.signOut).toHaveBeenCalledTimes(1);
    });
  });
});
