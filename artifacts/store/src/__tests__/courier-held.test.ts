import { describe, it, expect, vi, beforeEach } from "vitest";

const { cashGet } = vi.hoisted(() => ({ cashGet: vi.fn() }));
vi.mock("@/components/admin/cash/cash-api", () => ({ cashGet }));
const { fetchCourierHeld } = await import("@/components/admin/cash/courier-held");

// Pul audit 2026-12-24: the money page shows what couriers still hold for delivered orders.
describe("fetchCourierHeld", () => {
  beforeEach(() => cashGet.mockReset());

  it("sums each courier's open orders in qəpik, biggest first, and leaves out a courier with none", async () => {
    cashGet.mockImplementation(async (p?: string) => {
      const path = String(p);
      if (path === "/admin/couriers/cash?held=1") return { items: [
        { courier_id: "k", full_name: "Kamran" }, { courier_id: "e", full_name: "Elvin" }, { courier_id: "n", full_name: "Nurlan" },
      ] };
      if (path.includes("/k/")) return { items: [{ due: 0.1 }, { due: 0.2 }] };
      if (path.includes("/e/")) return { items: [{ due: 100 }] };
      return { items: [] };
    });
    const r = await fetchCourierHeld();
    expect(r.complete).toBe(true);
    expect(r.items.map((c) => [c.full_name, c.total, c.orders])).toEqual([["Elvin", 100, 1], ["Kamran", 0.3, 2]]);
  });

  it("takes the totals from one request when the API sends them", async () => {
    cashGet.mockResolvedValue({ held: [{ courier_id: "k", full_name: "Kamran", total: 0.3, orders: 2, oldest: null }] });
    const r = await fetchCourierHeld();
    expect(r).toEqual({ items: [{ courier_id: "k", full_name: "Kamran", total: 0.3, orders: 2, oldest: null }], complete: true });
    expect(cashGet).toHaveBeenCalledTimes(1);
  });

  it("says the list is not complete when one courier's orders fail", async () => {
    cashGet.mockImplementation(async (p?: string) => {
      const path = String(p);
      if (path === "/admin/couriers/cash?held=1") return { items: [{ courier_id: "k", full_name: "Kamran" }, { courier_id: "e", full_name: "Elvin" }] };
      if (path.includes("/k/")) throw new Error("down");
      return { items: [{ due: 5 }] };
    });
    const r = await fetchCourierHeld();
    expect(r.complete).toBe(false);
    expect(r.items).toHaveLength(1);
  });
});

describe("fetchCourierHeld with an older database", () => {
  it("falls back to the per-courier calls when the summary request fails", async () => {
    cashGet.mockReset();
    cashGet.mockImplementation(async (p?: string) => {
      const path = String(p);
      if (path === "/admin/couriers/cash?held=1") throw new Error("500");
      if (path === "/admin/couriers/cash") return { items: [{ courier_id: "k", full_name: "Kamran" }] };
      return { items: [{ due: 5 }] };
    });
    const r = await fetchCourierHeld();
    expect(r.complete).toBe(true);
    expect(r.items.map((c) => [c.full_name, c.total])).toEqual([["Kamran", 5]]);
  });
});
