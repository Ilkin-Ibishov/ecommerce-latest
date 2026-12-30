// @vitest-environment jsdom
// The Today screen's one request (docs/archive/design-notes/admin-today-one-request.md). Took over today-sales.test.ts; which
// Baku days "today" and "yesterday" are is now decided and tested in the API (api-server tests/unit/admin-today.test.ts).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor, act } from "@testing-library/react";
import { useTodayData } from "@/pages/admin/dashboard/useTodayData";
import { ADMIN_DATA_CHANGED_EVENT, refreshCachesOnAdminWrite } from "@/lib/admin-data-event";
import { daySummary, todayResponse } from "@/__tests__/helpers/today-response";
import { TODAY_FRESH_MS, startTodayEarly, todayQuery } from "@/pages/admin/dashboard/today-query";

const adminJson = vi.hoisted(() => vi.fn());
vi.mock("@/lib/admin-fetch", () => ({ adminJson }));
vi.mock("@/hooks/use-toast", () => ({ toastAdminError: vi.fn(), toast: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));

const t = (k: string) => k;
function setup(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  const render = () => renderHook(() => useTodayData(t, 0), { wrapper });
  return { client, render };
}

beforeEach(() => {
  adminJson.mockReset();
});
let stop: (() => void) | undefined;
afterEach(() => stop?.());

describe("useTodayData", () => {
  it("asks once, without dates, and gives today's and yesterday's sales", async () => {
    adminJson.mockResolvedValue(todayResponse({ sales: { today: daySummary(5), yesterday: daySummary(3) } }));
    const { result, unmount } = setup().render();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(adminJson.mock.calls.map((c) => c[0])).toEqual(["/api/admin/today"]);
    expect(result.current.sales).toMatchObject({ today: { revenue: 5 }, yesterday: { revenue: 3 }, failed: false });
    unmount();
  });

  it("a failed request leaves no numbers and shows the load error", async () => {
    adminJson.mockRejectedValue(new Error("boom"));
    const { result, unmount } = setup().render();
    await waitFor(() => expect(result.current.loadError).toBe("boom"));
    expect(result.current.sales).toEqual({ today: null, yesterday: null, loading: false, failed: true });
    expect(result.current).toMatchObject({ signalsFailed: true, lowStockCount: null, agedOrderHoldsCount: 0 });
    expect(result.current.places).toEqual({ box: null, bank: null, couriers: null, debts: null });
    unmount();
  });

  it("sections the role may not read are hidden, not failed", async () => {
    adminJson.mockResolvedValue(todayResponse({
      summary: null, signals: null, agedHolds: null, sales: null, onboarding: null,
      moneyPlaces: { cashBox: null, bank: null, couriers: null, debts: null },
    }));
    const { result, unmount } = setup().render();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toMatchObject({ loadError: null, signalsFailed: false, lowStockCount: null, onboarding: null });
    expect(result.current.sales.failed).toBe(false);
    expect(result.current.places).toEqual({ box: null, bank: null, couriers: null, debts: null });
    unmount();
  });

  it.each([
    ["summary", { summary: null }, { loadError: "Admin.Common.error", signalsFailed: false }],
    ["signals", { signals: null }, { loadError: null, signalsFailed: true, lowStockCount: null }],
    ["sales", { sales: null }, { loadError: null, sales: { today: null, yesterday: null, loading: false, failed: true } }],
  ])("a failed %s section shows its own failure state", async (name, section, expected) => {
    adminJson.mockResolvedValue(todayResponse({ ...section, errors: [name] }));
    const { result, unmount } = setup().render();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toMatchObject(expected);
    unmount();
  });

  it("a failed money part is left out, the others stay", async () => {
    adminJson.mockResolvedValue(todayResponse({
      moneyPlaces: { cashBox: null, bank: { started: false }, couriers: { held: [{ courier_id: "c", full_name: "C", total: "7.50", orders: "2", oldest: null }] }, debts: null },
      errors: ["moneyPlaces.cashBox", "moneyPlaces.debts"],
    }));
    const { result, unmount } = setup().render();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.places).toEqual({
      box: null, bank: { started: false }, debts: null,
      couriers: { complete: true, items: [{ courier_id: "c", full_name: "C", total: 7.5, orders: 2, oldest: null }] },
    });
    unmount();
  });

  it("an admin write reads it again", async () => {
    adminJson.mockResolvedValue(todayResponse());
    const { client, render } = setup();
    stop = refreshCachesOnAdminWrite(client);
    const { result, unmount } = render();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(client.getQueryCache().getAll()[0].queryKey.slice(0, 2)).toEqual(["admin", "today"]);
    act(() => { window.dispatchEvent(new Event(ADMIN_DATA_CHANGED_EVENT)); });
    await waitFor(() => expect(adminJson).toHaveBeenCalledTimes(2));
    unmount();
  });

  it("aborts its request on unmount", () => {
    adminJson.mockReturnValue(new Promise(() => undefined));
    const { unmount } = setup().render();
    const signal = (adminJson.mock.calls[0][1] as RequestInit).signal as AbortSignal;
    expect(signal.aborted).toBe(false);
    unmount();
    expect(signal.aborted).toBe(true);
  });

  it("on a second visit shows the cached figures and reads them again", async () => {
    adminJson.mockResolvedValue(todayResponse({ sales: { today: daySummary(1), yesterday: daySummary(1) } }));
    const { render } = setup();
    const first = render();
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    first.unmount();
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + TODAY_FRESH_MS + 1);
    const again = render();
    expect(again.result.current.sales.today).toMatchObject({ revenue: 1 });
    await waitFor(() => expect(adminJson).toHaveBeenCalledTimes(2));
    again.unmount();
    vi.restoreAllMocks();
  });

  it("does not ask again for an answer only moments old", async () => {
    adminJson.mockResolvedValue(todayResponse());
    const { render } = setup();
    const first = render();
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    first.unmount();
    const again = render();
    expect(again.result.current.loading).toBe(false);
    await new Promise((r) => setTimeout(r, 20));
    expect(adminJson).toHaveBeenCalledTimes(1);
    again.unmount();
  });

  it("uses the answer started with the session check instead of asking again (#890)", async () => {
    adminJson.mockResolvedValue(todayResponse({ sales: { today: daySummary(4), yesterday: daySummary(2) } }));
    const { client, render } = setup();
    startTodayEarly(client, "/admin/", "store-1", "user-1");
    startTodayEarly(client, "/admin/orders", "store-1", "user-1");
    await waitFor(() => expect(client.getQueryData(todayQuery("store-1", "user-1", 0).queryKey)).toBeDefined());
    expect(adminJson).toHaveBeenCalledTimes(1);
    expect(todayQuery("store-1", "user-1", 0).queryKey).toEqual(["admin", "today", "store-1", "user-1", 0]);
  });
});
