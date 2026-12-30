// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";

const adminJson = vi.hoisted(() => vi.fn());
/** Set to a number: the API from before needs_you, so the pills come from adminJson (GET /admin/inbox). */
const oldApi = vi.hoisted(() => ({ count: null as number | null }));
// The count request answers with whatever the case gives `adminJson`, so one mock drives both.
vi.mock("@/lib/admin-fetch", () => ({
  adminJson,
  adminFetch: async () => {
    if (oldApi.count !== null) return { ok: true, json: async () => ({ count: oldApi.count }) };
    const data = await adminJson();
    return { ok: true, json: async () => ({ count: 0, needs_you: data?.needs_you ?? [] }) };
  },
}));
// #541: counts show by permission; the owner holds every key (a test below swaps in a Cashier).
const role = vi.hoisted(() => ({ permissions: null as string[] | null }));
vi.mock("@/lib/hooks/useAdminRole", async () => {
  const { adminRoleFor } = await import("./helpers/admin-role");
  return {
    useAdminRole: () => role.permissions
      ? adminRoleFor("staff", { permissions: role.permissions as never })
      : adminRoleFor("admin"),
  };
});

const inbox = (...needs: [string, number][]) => ({ needs_you: needs.map(([key, count]) => ({ key, count })), events: [], seen_at: null });

// The hook keeps its counts at module level, so each test loads a fresh copy (and the React Testing Library
// copy that goes with it, so both share one React).
async function load() {
  vi.resetModules();
  const rtl = await import("@testing-library/react");
  const { useNeedsYouCounts } = await import("@/pages/admin/admin-layout/useNeedsYouCounts");
  return { ...rtl, useNeedsYouCounts };
}

beforeEach(() => { adminJson.mockReset(); role.permissions = null; oldApi.count = null; });

describe("useNeedsYouCounts", () => {
  it("two hooks mounted together make one request and map needs_you to counts", async () => {
    adminJson.mockResolvedValue(inbox(["orders_pending", 2], ["low_stock", 5]));
    const { renderHook, waitFor, useNeedsYouCounts } = await load();
    const a = renderHook(() => useNeedsYouCounts());
    const b = renderHook(() => useNeedsYouCounts());
    await waitFor(() => expect(a.result.current).toEqual({ orders_pending: 2, low_stock: 5 }));
    expect(b.result.current).toEqual({ orders_pending: 2, low_stock: 5 });
    expect(adminJson).toHaveBeenCalledTimes(1);
    a.unmount();
    b.unmount();
  });

  it("refetches when the inbox changes", async () => {
    adminJson.mockResolvedValueOnce(inbox(["orders_pending", 1])).mockResolvedValueOnce(inbox(["orders_pending", 4]));
    const { renderHook, waitFor, act, useNeedsYouCounts } = await load();
    const { result, unmount } = renderHook(() => useNeedsYouCounts());
    await waitFor(() => expect(result.current.orders_pending).toBe(1));
    act(() => { window.dispatchEvent(new Event("admin-inbox-changed")); });
    await waitFor(() => expect(result.current.orders_pending).toBe(4));
    expect(adminJson).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("a rejected request keeps the last counts", async () => {
    adminJson.mockResolvedValueOnce(inbox(["holds_overdue", 3])).mockRejectedValueOnce(new Error("offline"));
    const { renderHook, waitFor, act, useNeedsYouCounts } = await load();
    const { result, unmount } = renderHook(() => useNeedsYouCounts());
    await waitFor(() => expect(result.current.holds_overdue).toBe(3));
    act(() => { window.dispatchEvent(new Event("admin-inbox-changed")); });
    await waitFor(() => expect(adminJson).toHaveBeenCalledTimes(2));
    await act(async () => { await Promise.resolve(); });
    expect(result.current).toEqual({ holds_overdue: 3 });
    unmount();
  });

  it("an empty answer gives no counts and does not throw", async () => {
    adminJson.mockResolvedValue(undefined);
    const { renderHook, waitFor, useNeedsYouCounts } = await load();
    const { result, unmount } = renderHook(() => useNeedsYouCounts());
    await waitFor(() => expect(adminJson).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current).toEqual({}));
    unmount();
  });

  it("#541: shows only the counts the user's keys allow (§10.3)", async () => {
    role.permissions = ["counter.view", "counter.manage", "stock.view"]; // Cashier
    adminJson.mockResolvedValue(inbox(["orders_pending", 2], ["low_stock", 5], ["holds_overdue", 1], ["reviews_pending", 3], ["counter_needs_owner", 4]));
    const { renderHook, waitFor, useNeedsYouCounts } = await load();
    const { result, unmount } = renderHook(() => useNeedsYouCounts());
    await waitFor(() => expect(result.current).toEqual({ low_stock: 5, holds_overdue: 1 }));
    unmount();
  });
});

describe("the shared inbox copy", () => {
  it("a change announced while a request is out runs again after it", async () => {
    let release!: (v: unknown) => void;
    adminJson.mockReturnValueOnce(new Promise((r) => { release = r; })).mockResolvedValue(inbox(["orders_pending", 2]));
    const { renderHook, waitFor, act, useNeedsYouCounts } = await load();
    const { result, unmount } = renderHook(() => useNeedsYouCounts());
    act(() => { window.dispatchEvent(new Event("admin-inbox-changed")); });
    await act(async () => { release(inbox(["orders_pending", 1])); });
    await waitFor(() => expect(result.current.orders_pending).toBe(2));
    expect(adminJson).toHaveBeenCalledTimes(2);
    unmount();
  });
});

describe("an API from before needs_you", () => {
  it("keeps the new count and the old pills when the inbox fallback fails", async () => {
    oldApi.count = 3;
    adminJson.mockResolvedValueOnce(inbox(["low_stock", 5])).mockRejectedValue(new Error("down"));
    const { renderHook, waitFor, act } = await load();
    const { useInbox } = await import("@/pages/admin/admin-layout/useNeedsYouCounts");
    const { result, unmount } = renderHook(() => useInbox());
    await waitFor(() => expect(result.current).toEqual({ count: 3, needsYou: { low_stock: 5 } }));
    oldApi.count = 9;
    act(() => { window.dispatchEvent(new Event("admin-inbox-changed")); });
    await waitFor(() => expect(result.current).toEqual({ count: 9, needsYou: { low_stock: 5 } }));
    unmount();
  });
});
