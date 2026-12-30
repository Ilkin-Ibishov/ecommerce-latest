// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";

const api = vi.hoisted(() => ({ fetch: vi.fn(), json: vi.fn(), request: vi.fn() }));
vi.mock("@/lib/api-client", () => ({
  ADMIN_UNAUTHORIZED_EVENT: "x",
  ApiError: class extends Error {},
  apiRequest: api.request,
  apiRequestJson: api.json,
}));
vi.mock("@/lib/hooks/useAdminRole", async () => {
  const { adminRoleFor } = await import("./helpers/admin-role");
  return { useAdminRole: () => adminRoleFor("admin") };
});

import { renderHook, waitFor } from "@testing-library/react";
import { useInbox, useNeedsYouCounts } from "@/pages/admin/admin-layout/useNeedsYouCounts";
import { QueryClient } from "@tanstack/react-query";
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { ADMIN_DATA_CHANGED_EVENT, refreshCachesOnAdminWrite } from "@/lib/admin-data-event";

describe("admin requests", () => {
  it("the bell and the pills come from one request", async () => {
    api.request.mockResolvedValue({ ok: true, json: async () => ({ count: 7, needs_you: [{ key: "orders_pending", count: 2 }] }) });
    const bell = renderHook(() => useInbox(true));
    const pills = renderHook(() => useNeedsYouCounts());
    await waitFor(() => expect(bell.result.current.count).toBe(7));
    expect(pills.result.current).toEqual({ orders_pending: 2 });
    expect(api.request).toHaveBeenCalledTimes(1);
    expect(api.json).not.toHaveBeenCalled();
    bell.unmount();
    pills.unmount();
  });

  it("announces every write, failed ones too, and no read", async () => {
    const heard = vi.fn();
    window.addEventListener(ADMIN_DATA_CHANGED_EVENT, heard);
    api.request.mockResolvedValue({ ok: true });
    await adminFetch("/a");
    expect(heard).not.toHaveBeenCalled();
    await adminFetch("/a", { method: "PUT" });
    api.request.mockResolvedValueOnce({ ok: false });
    await adminFetch("/a", { method: "POST" });
    api.json.mockRejectedValueOnce(new Error("lost"));
    await expect(adminJson("/a", { method: "DELETE" })).rejects.toThrow("lost");
    expect(heard).toHaveBeenCalledTimes(3);
    window.removeEventListener(ADMIN_DATA_CHANGED_EVENT, heard);
  });

  it("a read-only POST is not a write", async () => {
    const heard = vi.fn();
    window.addEventListener(ADMIN_DATA_CHANGED_EVENT, heard);
    api.request.mockResolvedValue({ ok: true });
    api.json.mockResolvedValue({});
    await adminJson("https://api.example/api/admin/counter/lookup", { method: "POST" });
    await adminJson("/api/admin/returns/preview", { method: "POST" });
    await adminFetch("/api/admin/location-link", { method: "POST" });
    await adminFetch("/api/admin/barcodes/labels", { method: "POST" });
    expect(heard).not.toHaveBeenCalled();
    window.removeEventListener(ADMIN_DATA_CHANGED_EVENT, heard);
  });

  it("drops cached admin and shop reads after a write, until unsubscribed", async () => {
    const client = new QueryClient();
    const stale = (key: string) => client.getQueryState([key, "x"])?.isInvalidated;
    client.setQueryData(["admin", "x"], 1);
    client.setQueryData(["storefront", "x"], 1);
    const stop = refreshCachesOnAdminWrite(client);
    api.request.mockResolvedValue({ ok: true });
    await adminFetch("/a", { method: "PATCH" });
    expect([stale("admin"), stale("storefront")]).toEqual([true, true]);
    stop();
    client.setQueryData(["admin", "x"], 2);
    await adminFetch("/a", { method: "PATCH" });
    expect(stale("admin")).toBe(false);
  });
});
