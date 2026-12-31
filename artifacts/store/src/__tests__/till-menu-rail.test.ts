// @vitest-environment jsdom
// #872: the till keeps the menu's column while the catalogue loads, if the shop had a menu last time.
import { describe, it, expect, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { useMenuRail } from "@/components/admin/counter/useCatalogMenu";

beforeEach(() => localStorage.clear());

describe("useMenuRail", () => {
  it("draws no column while loading when the shop had no menu (or this browser never saw one)", () => {
    const { result } = renderHook(() => useMenuRail(false, false));
    expect(result.current).toBe(false);
  });

  it("keeps the column from the first frame when the shop had a menu last time, then follows the read", () => {
    localStorage.setItem("till.leftMenu", "true");
    const { result, rerender } = renderHook(({ has, settled }) => useMenuRail(has, settled), {
      initialProps: { has: false, settled: false },
    });
    expect(result.current).toBe(true);
    rerender({ has: true, settled: true });
    expect(result.current).toBe(true);
    rerender({ has: false, settled: true });
    expect(result.current).toBe(false);
    expect(localStorage.getItem("till.leftMenu")).toBe("false");
  });

  it("remembers a menu once the read answers", () => {
    renderHook(() => useMenuRail(true, true));
    expect(localStorage.getItem("till.leftMenu")).toBe("true");
  });
});
