// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, renderHook, act, cleanup } from "@testing-library/react";
import { StrictMode } from "react";
import { MENU_STORAGE_KEY, isTillPage, readMenuPref, useAdminMenu } from "@/pages/admin/admin-layout/useAdminMenu";
import azLayout from "@/lib/i18n/messages/az/admin/layout";
import enLayout from "@/lib/i18n/messages/en/admin/layout";
import ruLayout from "@/lib/i18n/messages/ru/admin/layout";

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("useAdminMenu unit (#616)", () => {
  it("treats unknown stored values as shown", () => {
    localStorage.setItem(MENU_STORAGE_KEY, "foo");
    expect(readMenuPref()).toBe("shown");
    const { result } = renderHook(() => useAdminMenu("/admin/orders", false));
    expect(result.current.hidden).toBe(false);
  });

  it("matches only the till route /admin/counter and /admin/counter/", () => {
    expect(isTillPage("/admin/counter")).toBe(true);
    expect(isTillPage("/admin/counter/")).toBe(true);
    expect(isTillPage("/admin/counter/sales")).toBe(false);
    expect(isTillPage("/admin/counter/receipt")).toBe(false);
  });

  it("has hideMenu and showMenu in az, en, and ru dictionaries", () => {
    expect(azLayout.Layout.hideMenu).toBe("Menyunu gizlət");
    expect(azLayout.Layout.showMenu).toBe("Menyunu göstər");
    expect(enLayout.Layout.hideMenu).toBe("Hide menu");
    expect(enLayout.Layout.showMenu).toBe("Show menu");
    expect(ruLayout.Layout.hideMenu).toBe("Скрыть меню");
    expect(ruLayout.Layout.showMenu).toBe("Показать меню");
  });

  it("hides on the very first render when returning to the till (no flash)", () => {
    const snapshots: boolean[] = [];
    let toggleFn: () => void = () => {};

    function Probe({ location }: { location: string }) {
      const menu = useAdminMenu(location, false);
      toggleFn = menu.toggle;
      snapshots.push(menu.hidden);
      return <div data-hidden={String(menu.hidden)} />;
    }

    const view = render(<Probe location="/admin/counter" />);
    expect(snapshots).toEqual([true]);

    act(() => toggleFn());
    expect(snapshots.at(-1)).toBe(false);

    view.rerender(<Probe location="/admin/orders" />);
    expect(snapshots.at(-1)).toBe(false);

    // Every render when re-entering the till must already be hidden (no flash of false)
    snapshots.length = 0;
    view.rerender(<Probe location="/admin/counter" />);
    expect(snapshots).not.toContain(false);
    expect(snapshots.at(-1)).toBe(true);
  });

  it("persists menu preference outside the state updater (StrictMode writes once)", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const wrapper = ({ children }: { children: React.ReactNode }) => <StrictMode>{children}</StrictMode>;
    const { result } = renderHook(() => useAdminMenu("/admin/orders", false), { wrapper });

    setItem.mockClear();
    act(() => result.current.toggle());

    expect(result.current.hidden).toBe(true);
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(setItem).toHaveBeenCalledWith(MENU_STORAGE_KEY, "hidden");
  });
});
