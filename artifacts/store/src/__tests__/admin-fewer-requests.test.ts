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
import { adminFetch } from "@/lib/admin-fetch";
import { ADMIN_DATA_CHANGED_EVENT } from "@/lib/admin-data-event";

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

  it("announces a successful write, not a read or a refused write", async () => {
    const heard = vi.fn();
    window.addEventListener(ADMIN_DATA_CHANGED_EVENT, heard);
    api.request.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true });
    await adminFetch("/a");
    await adminFetch("/a", { method: "POST" });
    expect(heard).not.toHaveBeenCalled();
    await adminFetch("/a", { method: "PUT" });
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener(ADMIN_DATA_CHANGED_EVENT, heard);
  });
});
