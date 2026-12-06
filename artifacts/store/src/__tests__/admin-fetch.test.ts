// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  signOut: vi.fn(),
  fetchMock: vi.fn(),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      getSession: mocks.getSession,
      signOut: mocks.signOut,
    },
  }),
  isSupabaseConfigured: () => true,
}));

import { adminFetch, adminJson, AdminApiError, ADMIN_UNAUTHORIZED_EVENT } from "@/lib/admin-fetch";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.signOut.mockResolvedValue({ error: null });
  mocks.getSession.mockResolvedValue({ data: { session: { access_token: "tok-123" } } });
  mocks.fetchMock.mockResolvedValue(
    new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  );
  vi.stubGlobal("fetch", mocks.fetchMock);
});

afterEach(() => {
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

  it("triggers supabase.auth.signOut and dispatches ADMIN_UNAUTHORIZED_EVENT once for concurrent 401s", async () => {
    let resolveSignOut!: () => void;
    mocks.signOut.mockImplementationOnce(
      () =>
        new Promise<{ error: null }>((resolve) => {
          resolveSignOut = () => resolve({ error: null });
        }),
    );
    mocks.fetchMock.mockImplementation(
      async () =>
        new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const onUnauthorized = vi.fn();
    window.addEventListener(ADMIN_UNAUTHORIZED_EVENT, onUnauthorized);
    try {
      const [res1, res2] = await Promise.all([
        adminFetch("/api/admin/coupons"),
        adminFetch("/api/admin/orders"),
      ]);
      expect(res1.status).toBe(401);
      expect(res2.status).toBe(401);
      expect(mocks.signOut).toHaveBeenCalledTimes(1);
      expect(onUnauthorized).toHaveBeenCalledTimes(1);
    } finally {
      resolveSignOut?.();
      await Promise.resolve();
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
