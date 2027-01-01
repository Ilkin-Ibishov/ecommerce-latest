// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { render, fireEvent, cleanup } from "@testing-library/react";
import { forwardRef, useImperativeHandle, useRef } from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { legacyAccess, type AdminAccess } from "@/lib/admin-access";
import { roleState } from "@/lib/admin-role-state";

const mocks = vi.hoisted(() => ({
  access: null as unknown as AdminAccess,
  lookupFocus: vi.fn(),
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
    const inputRef = useRef<HTMLInputElement>(null);
    useImperativeHandle(ref, () => ({
      focus: () => {
        mocks.lookupFocus();
        inputRef.current?.focus();
      },
      lookupProduct: vi.fn(),
    }));
    return <input ref={inputRef} data-testid="counter-lookup" />;
  }),
}));

vi.mock("@/components/admin/counter/FavoritesRow", () => ({ FavoritesRow: () => null }));
vi.mock("@/components/admin/counter/FavoritesDialog", () => ({ FavoritesDialog: () => null }));
vi.mock("@/components/admin/counter/useCounterFavorites", () => ({
  useCounterFavorites: () => ({ items: null, settled: true, add: vi.fn(), remove: vi.fn() }),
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
    allowZeroPriceSale: false, discountLimitPct: null,
    reset: vi.fn(),
  }),
}));

import AdminLayout from "@/pages/admin/AdminLayout";
import CounterPage from "@/pages/admin/CounterPage";

function setDesktopMatchMedia() {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: false,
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

beforeAll(async () => {
  await import("@/pages/admin/admin-layout/AdminAuthedShell");
}, 30_000);

beforeEach(() => {
  localStorage.clear();
  setDesktopMatchMedia();
  mocks.access = legacyAccess("admin");
  mocks.lookupFocus.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("CounterPage focus on menu toggle (#616)", () => {
  it("9: refocuses the product search after opening or hiding from the top-bar toggle", async () => {
    const loc = memoryLocation({ path: "/admin/counter", record: true });
    const { findByTestId } = render(
      <Router hook={loc.hook} searchHook={loc.searchHook}>
        <AdminLayout>
          <CounterPage />
        </AdminLayout>
      </Router>,
    );
    const input = await findByTestId("counter-lookup", {}, { timeout: 5000 });
    const topBarToggle = document.querySelector("header button[aria-controls='admin-sidebar']") as HTMLButtonElement;

    expect(mocks.lookupFocus).not.toHaveBeenCalled();

    topBarToggle.focus();
    fireEvent.click(topBarToggle);
    expect(mocks.lookupFocus).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(input);

    topBarToggle.focus();
    fireEvent.click(topBarToggle);
    expect(mocks.lookupFocus).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(input);
  });

  it("refocuses the product search when hiding via the single top-bar toggle (no duplicate sidebar button)", async () => {
    const loc = memoryLocation({ path: "/admin/counter", record: true });
    const { findByTestId } = render(
      <Router hook={loc.hook} searchHook={loc.searchHook}>
        <AdminLayout>
          <CounterPage />
        </AdminLayout>
      </Router>,
    );
    const input = await findByTestId("counter-lookup", {}, { timeout: 5000 });
    const topBarToggle = document.querySelector("header button[aria-controls='admin-sidebar']") as HTMLButtonElement;
    const sidebarHide = document.querySelector("#admin-sidebar button[aria-controls='admin-sidebar']");

    expect(sidebarHide).toBeNull();

    // Open the menu on the till first
    fireEvent.click(topBarToggle);
    expect(document.querySelector("#admin-sidebar")!.className).not.toContain("md:hidden");
    mocks.lookupFocus.mockClear();

    // Hide via the single top-bar toggle: focus must end on the product search
    topBarToggle.focus();
    fireEvent.click(topBarToggle);

    expect(document.querySelector("#admin-sidebar")!.className).toContain("md:hidden");
    expect(mocks.lookupFocus).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(input);
  });
});
