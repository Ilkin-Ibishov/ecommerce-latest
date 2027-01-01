// @vitest-environment jsdom
// #872: the till keeps the menu's column while the catalogue loads, if the shop had a menu last time.
// #921: the answer is remembered per signed-in person, so shops that share one admin address keep their own.
import { describe, it, expect, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { railKey, useMenuRail } from "@/components/admin/counter/useCatalogMenu";

const A = "00000000-0000-4000-8000-00000000a001";
const B = "00000000-0000-4000-8000-00000000b001";

beforeEach(() => localStorage.clear());

describe("useMenuRail", () => {
  it("draws no column while loading when the shop had no menu (or this browser never saw one)", () => {
    const { result } = renderHook(() => useMenuRail(false, false, A));
    expect(result.current).toBe(false);
  });

  it("keeps the column from the first frame when the shop had a menu last time, then follows the read", () => {
    localStorage.setItem(railKey(A), "true");
    const { result, rerender } = renderHook(({ has, settled }) => useMenuRail(has, settled, A), {
      initialProps: { has: false, settled: false },
    });
    expect(result.current).toBe(true);
    rerender({ has: true, settled: true });
    expect(result.current).toBe(true);
    rerender({ has: false, settled: true });
    expect(result.current).toBe(false);
    expect(localStorage.getItem(railKey(A))).toBe("false");
  });

  it("remembers a menu once the read answers", () => {
    renderHook(() => useMenuRail(true, true, A));
    expect(localStorage.getItem(railKey(A))).toBe("true");
  });

  it("keeps one answer per signed-in person: another shop on the same address starts from its own", () => {
    renderHook(() => useMenuRail(true, true, A));
    const { result } = renderHook(() => useMenuRail(false, false, B));
    expect(result.current).toBe(false);
    expect(localStorage.getItem(railKey(B))).toBeNull();
    expect(railKey(A)).not.toBe(railKey(B));
  });
});
