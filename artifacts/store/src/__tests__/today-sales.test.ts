// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { useTodaySales } from "@/pages/admin/dashboard/useTodaySales";

function createWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
}

const adminJson = vi.hoisted(() => vi.fn());
vi.mock("@/lib/admin-fetch", () => ({ adminJson }));

const urlOf = (call: unknown[]) => String(call[0]);

beforeEach(() => {
  adminJson.mockReset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-03-01T08:00:00+04:00"));
});
afterEach(() => vi.useRealTimers());

describe("useTodaySales", () => {
  it("asks for today's and yesterday's summary, one day each (Baku time)", async () => {
    adminJson.mockResolvedValue({ revenue: 1 });
    const { result, unmount } = renderHook(() => useTodaySales(0), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.loading).toBe(false));
    const urls = adminJson.mock.calls.map(urlOf);
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain("/admin/money/summary?from=2026-03-01&to=2026-03-01");
    expect(urls[1]).toContain("/admin/money/summary?from=2026-02-28&to=2026-02-28");
    expect(result.current.failed).toBe(false);
    unmount();
  });

  it("a failed request sets failed and leaves no numbers", async () => {
    adminJson.mockRejectedValue(new Error("boom"));
    const { result, unmount } = renderHook(() => useTodaySales(0), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current).toMatchObject({ today: null, yesterday: null, loading: false });
    unmount();
  });

  it("aborts its requests on unmount", () => {
    adminJson.mockReturnValue(new Promise(() => undefined));
    const { unmount } = renderHook(() => useTodaySales(0), { wrapper: createWrapper() });
    const signals = adminJson.mock.calls.map((c) => (c[1] as RequestInit).signal as AbortSignal);
    expect(signals).toHaveLength(2);
    expect(signals.every((s) => !s.aborted)).toBe(true);
    unmount();
    expect(signals.every((s) => s.aborted)).toBe(true);
  });
});

describe("useTodaySales on a second visit", () => {
  it("shows the cached figures and reads them again", async () => {
    adminJson.mockResolvedValue({ revenue: 1 });
    const wrapper = createWrapper();
    const first = renderHook(() => useTodaySales(0), { wrapper });
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    first.unmount();
    const again = renderHook(() => useTodaySales(0), { wrapper });
    expect(again.result.current.today).toEqual({ revenue: 1 });
    await waitFor(() => expect(adminJson).toHaveBeenCalledTimes(4));
    again.unmount();
  });
});
