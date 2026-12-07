// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({ getSession: vi.fn(), fetchMock: vi.fn() }));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: { getSession: mocks.getSession, signOut: vi.fn().mockResolvedValue({}) } }),
}));

import { apiFetch, apiRequest } from "@/lib/api-client";
import { getStoreId } from "@/lib/store-context";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSession.mockResolvedValue({ data: { session: { access_token: "tok" } } });
  mocks.fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", mocks.fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("api client", () => {
  it("adds the API base once and sends x-store-id", async () => {
    await apiFetch("/orders");
    const [url, init] = mocks.fetchMock.mock.calls[0];
    expect(url).toBe("/api/orders");
    expect(new Headers(init.headers).get("x-store-id")).toBe(getStoreId());
  });

  it("apiRequest leaves a complete URL alone", async () => {
    await apiRequest("/api/admin/x");
    expect(mocks.fetchMock.mock.calls[0][0]).toBe("/api/admin/x");
  });

  it("auth: user attaches the bearer token, none does not", async () => {
    await apiFetch("/a", { auth: "user" });
    await apiFetch("/b");
    expect(new Headers(mocks.fetchMock.mock.calls[0][1].headers).get("Authorization")).toBe("Bearer tok");
    expect(new Headers(mocks.fetchMock.mock.calls[1][1].headers).get("Authorization")).toBeNull();
  });
});
