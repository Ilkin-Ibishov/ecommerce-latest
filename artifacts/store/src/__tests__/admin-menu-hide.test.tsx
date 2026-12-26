// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { render, fireEvent, cleanup, act, screen } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { legacyAccess, type AdminAccess } from "@/lib/admin-access";
import { roleState } from "@/lib/admin-role-state";
import { MENU_STORAGE_KEY } from "@/pages/admin/admin-layout/useAdminMenu";

const mocks = vi.hoisted(() => ({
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
  AdminRoleContext: { Provider: ({ children }: { children: React.ReactNode }) => children },
}));

import AdminLayout from "@/pages/admin/AdminLayout";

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

async function renderLayout(initialPath: string) {
  const loc = memoryLocation({ path: initialPath, record: true });
  const utils = render(
    <Router hook={loc.hook} searchHook={loc.searchHook}>
      <AdminLayout>
        <div data-testid="page-body">Page</div>
      </AdminLayout>
    </Router>,
  );
  await screen.findByTestId("page-body", {}, { timeout: 5000 });
  return { ...utils, loc };
}

beforeAll(async () => {
  await import("@/pages/admin/admin-layout/AdminAuthedShell");
}, 30_000);

beforeEach(() => {
  localStorage.clear();
  setMatchMedia(false);
  mocks.access = legacyAccess("admin");
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("AdminLayout hide/show sidebar (#616)", () => {
  it("1–2: shows menu by default on desktop and hides on top-bar toggle, saving to localStorage", async () => {
    await renderLayout("/admin/orders");
    const aside = document.querySelector("#admin-sidebar")!;
    const toggle = document.querySelector("header button[aria-controls='admin-sidebar']") as HTMLButtonElement;

    expect(aside.className).not.toContain("md:hidden");
    expect(toggle.getAttribute("aria-label")).toBe("Menyunu gizlət");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(toggle);

    expect(aside.className).toContain("md:hidden");
    expect(localStorage.getItem(MENU_STORAGE_KEY)).toBe("hidden");
    expect(toggle.getAttribute("aria-label")).toBe("Menyunu göstər");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("3: restores hidden state from localStorage on ordinary pages", async () => {
    localStorage.setItem(MENU_STORAGE_KEY, "hidden");
    await renderLayout("/admin/products");
    expect(document.querySelector("#admin-sidebar")!.className).toContain("md:hidden");
  });

  it("4: opens /admin/counter hidden even when saved choice is shown, lifting max-w-[1296px]", async () => {
    localStorage.setItem(MENU_STORAGE_KEY, "shown");
    await renderLayout("/admin/counter");
    const main = document.querySelector("#admin-main")!;

    expect(document.querySelector("#admin-sidebar")!.className).toContain("md:hidden");
    expect(main.className).toContain("max-w-none");
    expect(main.className).not.toContain("max-w-[1296px]");
  });

  it("5: opening the menu on the till does not write localStorage and resets when returning", async () => {
    localStorage.setItem(MENU_STORAGE_KEY, "shown");
    const { loc } = await renderLayout("/admin/counter");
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

  it("6: saved hidden wins after opening the menu on the till and leaving", async () => {
    localStorage.setItem(MENU_STORAGE_KEY, "hidden");
    const { loc } = await renderLayout("/admin/counter");
    const aside = document.querySelector("#admin-sidebar")!;
    const toggle = document.querySelector("header button[aria-controls='admin-sidebar']") as HTMLButtonElement;

    fireEvent.click(toggle);
    expect(aside.className).not.toContain("md:hidden");

    act(() => loc.navigate("/admin/orders"));
    expect(aside.className).toContain("md:hidden");
  });

  it("7: /admin/counter/sales follows saved choice, not the till rule", async () => {
    localStorage.setItem(MENU_STORAGE_KEY, "shown");
    await renderLayout("/admin/counter/sales");

    expect(document.querySelector("#admin-sidebar")!.className).not.toContain("md:hidden");
    expect(document.querySelector("#admin-main")!.className).toContain("max-w-[1296px]");
  });

  it("8: keeps a single desktop sidebar toggle in the top bar (none duplicated in the sidebar)", async () => {
    await renderLayout("/admin/orders");
    const sidebarToggle = document.querySelector("#admin-sidebar button[aria-controls='admin-sidebar']");
    const topBarToggle = document.querySelector("header button[aria-controls='admin-sidebar']") as HTMLButtonElement;

    expect(sidebarToggle).toBeNull();
    expect(topBarToggle).toBeTruthy();
  });

  it("10: phone width keeps desktop-only controls hidden with md:flex and does not add md:hidden to aside", async () => {
    localStorage.setItem(MENU_STORAGE_KEY, "hidden");
    setMatchMedia(true);
    await renderLayout("/admin/counter");
    const topBarToggle = document.querySelector("header button[aria-controls='admin-sidebar']") as HTMLButtonElement;
    const sidebarToggle = document.querySelector("#admin-sidebar button[aria-controls='admin-sidebar']");

    expect(document.querySelector("#admin-sidebar")!.className).not.toContain("md:hidden");
    expect(topBarToggle.className).toContain("md:flex");
    expect(sidebarToggle).toBeNull();
  });

  it("11: falls back to shown when localStorage throws", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    await renderLayout("/admin/orders");
    const aside = document.querySelector("#admin-sidebar")!;
    const toggle = document.querySelector("header button[aria-controls='admin-sidebar']") as HTMLButtonElement;

    expect(aside.className).not.toContain("md:hidden");
    fireEvent.click(toggle);
    expect(aside.className).toContain("md:hidden");
  });
});
