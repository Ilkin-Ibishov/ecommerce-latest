// @vitest-environment jsdom
/** #702: a GET that hits the API rate limit waits Retry-After and tries once; the error text is readable. */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({ getSession: vi.fn(), fetchMock: vi.fn() }));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: { getSession: mocks.getSession, signOut: vi.fn().mockResolvedValue({}) } }),
}));

import { ApiError, apiFetch, apiJson } from "@/lib/api-client";
import { rateLimitText, retryAfterMs } from "@/lib/rate-limit";

const limited = (retryAfter: string | null) =>
  new Response(JSON.stringify({ error: "Too many requests, please try again later", code: "rate_limited" }), {
    status: 429,
    headers: retryAfter == null ? {} : { "Retry-After": retryAfter },
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  mocks.getSession.mockResolvedValue({ data: { session: null } });
  vi.stubGlobal("fetch", mocks.fetchMock);
  document.documentElement.lang = "az";
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("API rate limit in the client", () => {
  it("a GET waits Retry-After and retries once", async () => {
    mocks.fetchMock.mockResolvedValueOnce(limited("2")).mockResolvedValueOnce(new Response("{}", { status: 200 }));
    const p = apiFetch("/products");
    await vi.advanceTimersByTimeAsync(2_000);
    expect((await p).status).toBe(200);
    expect(mocks.fetchMock).toHaveBeenCalledTimes(2);
  });

  it("a POST, a long wait, an empty or missing Retry-After is not retried", async () => {
    mocks.fetchMock.mockResolvedValue(limited("2"));
    expect((await apiFetch("/orders", { method: "POST", body: "{}" })).status).toBe(429);
    mocks.fetchMock.mockResolvedValue(limited("45"));
    expect((await apiFetch("/products")).status).toBe(429);
    mocks.fetchMock.mockResolvedValue(limited(null));
    expect((await apiFetch("/products")).status).toBe(429);
    mocks.fetchMock.mockResolvedValue(limited("   "));
    expect((await apiFetch("/products")).status).toBe(429);
    expect(mocks.fetchMock).toHaveBeenCalledTimes(4);
  });

  it("an aborted GET does not retry after hitting 429", async () => {
    const controller = new AbortController();
    mocks.fetchMock.mockResolvedValueOnce(limited("5"));
    const p = apiFetch("/products", { signal: controller.signal });
    await Promise.resolve();
    controller.abort();
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await p).status).toBe(429);
    expect(mocks.fetchMock).toHaveBeenCalledTimes(1);
  });

  it("apiJson throws the page-language text, not the raw English message", async () => {
    mocks.fetchMock.mockResolvedValue(limited("45"));
    const err = await apiJson("/admin/team").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(429);
    expect((err as ApiError).message).toBe(rateLimitText("az"));
    expect((err as ApiError).code).toBe("rate_limited");
  });

  it("a business 429 keeps its own message", async () => {
    mocks.fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "too_many_pending_orders" }), { status: 429 }));
    const err = (await apiJson("/orders", { method: "POST", body: "{}" }).catch((e: unknown) => e)) as ApiError;
    expect(err.message).toBe("too_many_pending_orders");
  });

  it("reads Retry-After and the page language", () => {
    expect(retryAfterMs(limited("3"))).toBe(3_000);
    expect(retryAfterMs(limited(null), 7)).toBe(7);
    expect(rateLimitText("ru")).toMatch(/минуту/);
    expect(rateLimitText("en-US")).toMatch(/minute/);
    expect(rateLimitText("xx")).toBe(rateLimitText("az"));
  });
});
