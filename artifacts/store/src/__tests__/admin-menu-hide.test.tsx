// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act, renderHook } from "@testing-library/react";
import { forwardRef, useImperativeHandle } from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { legacyAccess, type AdminAccess } from "@/lib/admin-access";
import { roleState } from "@/lib/admin-role-state";
import { AdminMenuContext } from "@/components/admin/admin-menu-context";
import { MENU_STORAGE_KEY, isTillPage, readMenuPref, useAdminMenu } from "@/pages/admin/admin-layout/useAdminMenu";
import azLayout from "@/lib/i18n/messages/az/admin/layout";
import enLayout from "@/lib/i18n/messages/en/admin/layout";
import ruLayout from "@/lib/i18n/messages/ru/admin/layout";

const mocks = vi.hoisted(() => ({
  lookupFocus: vi.fn(),
  access: null as unknown as AdminAccess,
}));

vi.mock("@/pages/admin/admin-layout/useAdminSession", () => ({
  useAdminSession: () => ({
    authStatus: "authenticated",
    setAuthStatus: vi.fn(),
    userId: "owner-1",
    access: mocks.access,
    bootstrapAvailable: false,
    inboxCount: 0,
    authed: true,
    verifySession: vi.fn(),
    refreshAccess: vi.fn(),
    handleSignOut: vi.fn(),
    sessionExpired: false,
  }),
}));

vi.mock("@/pages/admin/admin-layout/useStoreBrand", () => ({
  useStoreBrand: () => ({ storeName: "Test Shop", logoUrl: null }),
}));

vi.mock("@/components/design/DesignScope", () => ({ DesignScope: () => null }));
vi.mock("@/components/admin/PlanBanner", () => ({ PlanBanner: () => null }));
vi.mock("@/components/admin/LocaleSwitcher", () => ({ LocaleSwitcher: () => null }));
vi.mock("@/pages/admin/admin-layout/CommandPalette", () => ({ CommandPalette: () => null }));
vi.mock("@/pages/admin/admin-layout/PlusSheet", () => ({ PlusSheet: () => null }));
vi.mock("@/pages/admin/admin-layout/NotificationBell", () => ({ NotificationBell: () => null }));
vi.mock("@/pages/admin/admin-layout/SidebarNav", () => ({ SidebarNav: () => <nav data-testid="sidebar-nav" /> }));
vi.mock("@/pages/admin/admin-layout/AdminBottomNav", () => ({ AdminBottomNav: () => <div data-testid="bottom-nav" /> }));
vi.mock("@/pages/admin/admin-layout/ModuleHeader", () => ({ ModuleHeader: () => null }));

vi.mock("@/lib/hooks/useAdminRole", () => ({
  useAdminRole: () => roleState(mocks.access, "owner-1", false),
  AdminRoleContext: {
    Provider: ({ children }: { children: React.ReactNode }) => children,
  },
}));

vi.mock("@/components/admin/counter/LookupBox", () => ({
  LookupBox: forwardRef((_props: unknown, ref) => {
    useImperativeHandle(ref, () => ({
      focus: mocks.lookupFocus,
      lookupProduct: vi.fn(),
    }));
    return <input data-testid="counter-lookup" />;
  }),
}));

vi.mock("@/components/admin/counter/FavoritesRow", () => ({ FavoritesRow: () => null }));
vi.mock("@/components/admin/counter/FavoritesDialog", () => ({ FavoritesDialog: () => null }));
vi.mock("@/components/admin/counter/useCounterFavorites", () => ({
  useCounterFavorites: () => ({ items: null, add: vi.fn(), remove: vi.fn() }),
}));
vi.mock("@/components/admin/counter/VariantPicker", () => ({ VariantPicker: () => null }));
vi.mock("@/components/admin/counter/CartLines", () => ({ CartLines: () => null }));
vi.mock("@/components/admin/counter/PickupPanel", () => ({ PickupPanel: () => null }));
vi.mock("@/components/admin/counter/CounterCheckoutPanel", () => ({ CounterCheckoutPanel: () => null }));
vi.mock("@/components/admin/counter/PaymentConfirmationModal", () => ({ PaymentConfirmationModal: () => null }));
vi.mock("@/components/admin/counter/ReceiptModal", () => ({ ReceiptModal: () => null }));
vi.mock("@/components/admin/counter/useCounterSale", () => ({
  useCounterSale: () => ({
    saleId: 0,
    pending: false,
    outcome: null,
    setOutcome: vi.fn(),
    showConfirm: false,
    setShowConfirm: vi.fn(),
    completedReceipt: null,
    setCompletedReceipt: vi.fn(),
    canDiscard: false,
    complete: vi.fn(),
    handleOpenConfirm: vi.fn(),
    discardAttempt: vi.fn(),
    withdraw: vi.fn(),
  }),
}));
vi.mock("@/components/admin/counter/useTillPayment", () => ({
  useTillPayment: () => ({
    choice: "cash",
    legs: [],
    needsCustomer: false,
    customer: null,
    allowZeroPriceSale: false,
    reset: vi.fn(),
  }),
}));

import AdminLayout from "@/pages/admin/AdminLayout";
import CounterPage from "@/pages/admin/CounterPage";

function setMatchMedia(isPhone: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: query.includes("767px") ? isPhone : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  });
}

function renderLayout(initialPath: string) {
  const loc = memoryLocation({ path: initialPath, record: true });
  const utils = render(
    <Router hook={loc.hook} searchHook={loc.searchHook}>
      <AdminLayout>
        <div data-testid="page-body">Page</div>
      </AdminLayout>
    </Router>,
  );
  return { ...utils, loc };
}

beforeEach(() => {
  localStorage.clear();
  setMatchMedia(false);
  mocks.access = legacyAccess("admin");
  mocks.lookupFocus.mockReset();
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("useAdminMenu unit", () => {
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
});

describe("AdminLayout hide/show sidebar (#616)", () => {
  it("1–2: shows menu by default on desktop and hides on top-bar toggle, saving to localStorage", () => {
    renderLayout("/admin/orders");
    const aside = document.querySelector("#admin-sidebar")!;
    const header = document.querySelector("header")!;
    const toggle = header.querySelector("button[aria-controls='admin-sidebar']") as HTMLButtonElement;

    expect(aside.className).not.toContain("md:hidden");
    expect(toggle.getAttribute("aria-label")).toBe("Menyunu gizlət");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(toggle);

    expect(aside.className).toContain("md:hidden");
    expect(localStorage.getItem(MENU_STORAGE_KEY)).toBe("hidden");
    expect(toggle.getAttribute("aria-label")).toBe("Menyunu göstər");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("3: restores hidden state from localStorage on ordinary pages", () => {
    localStorage.setItem(MENU_STORAGE_KEY, "hidden");
    renderLayout("/admin/products");
    const aside = document.querySelector("#admin-sidebar")!;
    expect(aside.className).toContain("md:hidden");
  });

  it("4: opens /admin/counter hidden even when saved choice is shown, lifting max-w-[1296px]", () => {
    localStorage.setItem(MENU_STORAGE_KEY, "shown");
    renderLayout("/admin/counter");
    const aside = document.querySelector("#admin-sidebar")!;
    const main = document.querySelector("#admin-main")!;

    expect(aside.className).toContain("md:hidden");
    expect(main.className).toContain("max-w-none");
    expect(main.className).not.toContain("max-w-[1296px]");
  });

  it("5: opening the menu on the till does not write localStorage and resets when returning", () => {
    localStorage.setItem(MENU_STORAGE_KEY, "shown");
    const { loc } = renderLayout("/admin/counter");
    const aside = document.querySelector("#admin-sidebar")!;
    const toggle = document.querySelector("header button[aria-controls='admin-sidebar']") as HTMLButtonElement;

    expect(aside.className).toContain("md:hidden");
    fireEvent.click(toggle);
    expect(aside.className).not.toContain("md:hidden");
    expect(localStorage.getItem(MENU_STORAGE_KEY)).toBe("shown");

    act(() => loc.navigate("/admin/orders"));
    expect(aside.className).not.toContain("md:hidden");

    act(() => loc.navigate("/admin/counter"));
    expect(aside.className).toContain("md:hidden");
  });

  it("6: saved hidden wins after opening the menu on the till and leaving", () => {
    localStorage.setItem(MENU_STORAGE_KEY, "hidden");
    const { loc } = renderLayout("/admin/counter");
    const aside = document.querySelector("#admin-sidebar")!;
    const toggle = document.querySelector("header button[aria-controls='admin-sidebar']") as HTMLButtonElement;

    expect(aside.className).toContain("md:hidden");
    fireEvent.click(toggle);
    expect(aside.className).not.toContain("md:hidden");

    act(() => loc.navigate("/admin/orders"));
    expect(aside.className).toContain("md:hidden");
  });

  it("7: /admin/counter/sales follows saved choice, not the till rule", () => {
    localStorage.setItem(MENU_STORAGE_KEY, "shown");
    renderLayout("/admin/counter/sales");
    const aside = document.querySelector("#admin-sidebar")!;
    const main = document.querySelector("#admin-main")!;

    expect(aside.className).not.toContain("md:hidden");
    expect(main.className).toContain("max-w-[1296px]");
  });

  it("8: hiding from the sidebar button moves focus to the top-bar toggle", () => {
    renderLayout("/admin/orders");
    const sidebarHide = document.querySelector("#admin-sidebar button[aria-controls='admin-sidebar']") as HTMLButtonElement;
    const topBarToggle = document.querySelector("header button[aria-controls='admin-sidebar']") as HTMLButtonElement;

    sidebarHide.focus();
    fireEvent.click(sidebarHide);

    expect(document.querySelector("#admin-sidebar")!.className).toContain("md:hidden");
    expect(document.activeElement).toBe(topBarToggle);
  });

  it("10: phone width keeps desktop-only controls hidden with md:flex and does not add md:hidden to aside", () => {
    localStorage.setItem(MENU_STORAGE_KEY, "hidden");
    setMatchMedia(true);
    renderLayout("/admin/counter");
    const aside = document.querySelector("#admin-sidebar")!;
    const topBarToggle = document.querySelector("header button[aria-controls='admin-sidebar']") as HTMLButtonElement;
    const sidebarHide = document.querySelector("#admin-sidebar button[aria-controls='admin-sidebar']") as HTMLButtonElement;

    expect(aside.className).not.toContain("md:hidden");
    expect(topBarToggle.className).toContain("hidden");
    expect(topBarToggle.className).toContain("md:flex");
    expect(sidebarHide.className).toContain("hidden");
    expect(sidebarHide.className).toContain("md:flex");
  });

  it("11: falls back to shown when localStorage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    renderLayout("/admin/orders");
    const aside = document.querySelector("#admin-sidebar")!;
    const toggle = document.querySelector("header button[aria-controls='admin-sidebar']") as HTMLButtonElement;

    expect(aside.className).not.toContain("md:hidden");
    fireEvent.click(toggle);
    expect(aside.className).toContain("md:hidden");
  });
});

describe("CounterPage focus on menu toggle (#616)", () => {
  it("9: refocuses the product search when menuHidden changes after mount", () => {
    const loc = memoryLocation({ path: "/admin/counter", record: true });
    const { rerender } = render(
      <Router hook={loc.hook} searchHook={loc.searchHook}>
        <AdminMenuContext.Provider value={{ menuHidden: true }}>
          <CounterPage />
        </AdminMenuContext.Provider>
      </Router>,
    );
    expect(mocks.lookupFocus).not.toHaveBeenCalled();

    rerender(
      <Router hook={loc.hook} searchHook={loc.searchHook}>
        <AdminMenuContext.Provider value={{ menuHidden: false }}>
          <CounterPage />
        </AdminMenuContext.Provider>
      </Router>,
    );
    expect(mocks.lookupFocus).toHaveBeenCalledTimes(1);

    rerender(
      <Router hook={loc.hook} searchHook={loc.searchHook}>
        <AdminMenuContext.Provider value={{ menuHidden: true }}>
          <CounterPage />
        </AdminMenuContext.Provider>
      </Router>,
    );
    expect(mocks.lookupFocus).toHaveBeenCalledTimes(2);
  });
});
