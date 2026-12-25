// @vitest-environment jsdom
// The one product search of the admin: every box waits, asks and drops late answers the same way.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ adminJson: vi.fn() }));
vi.mock("@/lib/admin-fetch", () => ({ adminFetch: vi.fn(), adminJson: mocks.adminJson }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "az" }) }));

import { CreateDepositModal } from "@/components/admin/CreateDepositModal";
import { VariantSearch } from "@/components/admin/order-desk/VariantSearch";
import { useProductLookup } from "@/lib/hooks/useProductLookup";

const item = (id: string, title: string) => ({
  variant_id: id, product_id: `p-${id}`, sku: id, title, image: null, options: [], price: 10, on_hand: 5, available: 5,
  reserved_quantity: 0, pack_quantity: 1, reservations: [],
});
const TOWER = item("v-1", "Qız Qalası");
const RING = item("v-2", "Qızıl üzük");

/** Requests that wait: `answer(text, items)` lets one through, in any order. */
let waiting: Map<string, (items: unknown[] | Error) => void>;
const answer = (text: string, items: unknown[] | Error) => act(async () => waiting.get(text)!(items));
const asked = () => mocks.adminJson.mock.calls.map((c) => c as [string, RequestInit]);
const pause = () => act(() => vi.advanceTimersByTimeAsync(200));

beforeEach(() => {
  vi.useFakeTimers();
  waiting = new Map();
  mocks.adminJson.mockReset().mockImplementation((_url: string, init: RequestInit) => new Promise((resolve, reject) => {
    const { q } = JSON.parse(String(init.body)) as { q: string };
    waiting.set(q, (items) => (items instanceof Error ? reject(items) : resolve({ matched_by: "search", items })));
  }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useProductLookup", () => {
  it("asks once after the typing stops, with the text in the body, and not for one letter", async () => {
    const { result } = renderHook(() => useProductLookup());
    act(() => result.current.type("q"));
    await pause();
    expect(asked()).toEqual([]);
    act(() => result.current.type("qı"));
    act(() => result.current.type(" qız "));
    expect(result.current.searching).toBe(true);
    await pause();
    expect(asked()).toEqual([["/api/admin/counter/lookup", { method: "POST", body: '{"q":"qız"}' }]]);
    await answer("qız", [TOWER]);
    expect(result.current).toMatchObject({ items: [TOWER], forText: "qız", searching: false, miss: null });
  });

  it("drops an answer to an older text and keeps the older matches until the newest answer", async () => {
    const { result } = renderHook(() => useProductLookup());
    act(() => result.current.type("qız"));
    await pause();
    await answer("qız", [TOWER, RING]);
    act(() => result.current.type("qızı"));
    await pause();
    act(() => result.current.type("qızıl"));
    await pause();
    await answer("qızıl", [RING]);
    await answer("qızı", [TOWER]);
    expect(result.current).toMatchObject({ items: [RING], forText: "qızıl" });
  });

  it("tells a failed search from one that found nothing", async () => {
    const { result } = renderHook(() => useProductLookup());
    act(() => result.current.type("zzz"));
    await pause();
    await answer("zzz", []);
    expect(result.current.miss).toEqual({ kind: "notFound", text: "zzz" });
    act(() => result.current.type("zzzz"));
    await pause();
    await answer("zzzz", new Error("boom"));
    expect(result.current.miss).toEqual({ kind: "failed", text: "zzzz" });
  });
});

// The answer to a text typed just before the choice used to fill the list again, under an empty box.
describe("a late answer after a product was chosen", () => {
  const typeAndPick = async (box: HTMLElement, pick: () => void) => {
    fireEvent.change(box, { target: { value: "qız" } });
    await pause();
    await answer("qız", [TOWER]);
    fireEvent.change(box, { target: { value: "qızı" } });
    await pause();
    pick();
    await answer("qızı", [RING]);
  };

  it("does not come back in the search of a manual order", async () => {
    const onPick = vi.fn();
    render(React.createElement(VariantSearch, { onPick }));
    await typeAndPick(screen.getByRole("searchbox"), () => fireEvent.click(screen.getByRole("button", { name: "Admin.OrderDesk.add" })));
    expect(onPick).toHaveBeenCalledExactlyOnceWith(TOWER);
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("does not come back in the deposit dialog", async () => {
    render(React.createElement(CreateDepositModal, { open: true, onClose: vi.fn(), onCreated: vi.fn() }));
    await typeAndPick(screen.getByRole("searchbox"), () => fireEvent.click(screen.getByRole("button", { name: /Qız Qalası/ })));
    fireEvent.click(screen.getByRole("button", { name: "Admin.Reservations.change" }));
    expect(screen.queryByText(/Qızıl üzük/)).toBeNull();
  });
});
