// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, cleanup, screen, within } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { I18nProvider } from "@/lib/i18n/context";
import { ModuleHeader } from "@/pages/admin/admin-layout/ModuleHeader";
import { AdminTopBar } from "@/pages/admin/admin-layout/AdminTopBar";
import { headerRoute } from "@/pages/admin/admin-layout/module-chrome";
import { ModuleChromeContext } from "@/components/admin/module-chrome-context";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { legacyAccess } from "@/lib/admin-access";

const counts = vi.hoisted(() => ({ value: {} as Record<string, number> }));
vi.mock("@/pages/admin/admin-layout/useNeedsYouCounts", () => ({ useNeedsYouCounts: () => counts.value }));

afterEach(() => {
  cleanup();
  counts.value = {};
});

function renderHeader(path: string, role: "admin" | "staff" = "admin") {
  const route = headerRoute(path, legacyAccess(role));
  if (!route) throw new Error("no module header for " + path);
  const { hook } = memoryLocation({ path, static: true });
  render(
    React.createElement(I18nProvider, { locale: "en", includeAdmin: true, children: React.createElement(Router, { hook, children: React.createElement(ModuleHeader, { route, setActionsSlot: () => undefined, setSubtitleSlot: () => undefined }) }) }),
  );
}

describe("module header", () => {
  it("on a tab's own route shows the module h1 and marks the tab current", () => {
    renderHeader("/admin/receipts");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Inventory");
    const current = screen.getAllByRole("link", { name: "Goods in" }).filter((a) => a.getAttribute("aria-current") === "page");
    expect(current.length).toBeGreaterThan(0);
  });

  it("on a detail page shows only the tab row with the owning tab current", () => {
    renderHeader("/admin/gift-boxes/abc");
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    const nav = screen.getAllByRole("navigation", { name: "Section pages" })[0];
    expect(within(nav).getByRole("link", { name: "Gift boxes" }).getAttribute("aria-current")).toBe("page");
  });

  it("the module action shows on the tab that is not its target and hides on its own tab", () => {
    renderHeader("/admin/inventory");
    expect(screen.getByRole("link", { name: /New Receipt/ }).getAttribute("href")).toBe("/admin/receipts?new=1");
    cleanup();
    renderHeader("/admin/receipts");
    expect(screen.queryByRole("link", { name: /New Receipt/ })).toBeNull();
  });

  it("a seller gets no Stock action", () => {
    renderHeader("/admin/inventory", "staff");
    expect(screen.queryByRole("link", { name: /New Receipt/ })).toBeNull();
  });

  it("a tab with a badge shows its count", () => {
    counts.value = { holds_overdue: 3 };
    renderHeader("/admin/reservations");
    const nav = screen.getAllByRole("navigation", { name: "Section pages" })[0];
    expect(within(nav).getByRole("link", { name: /Held items/ }).textContent).toContain("3");
  });

  it("an owning context turns AdminPageHeader into portals: no h1, actions in the slot", () => {
    const slot = document.createElement("div");
    document.body.appendChild(slot);
    render(
      React.createElement(ModuleChromeContext.Provider, { value: { ownsTitle: true, actionsSlot: slot, subtitleSlot: null } },
        React.createElement(AdminPageHeader, { title: "Page", actions: React.createElement("button", null, "Export") })),
    );
    expect(screen.queryByRole("heading")).toBeNull();
    expect(within(slot).getByRole("button", { name: "Export" })).toBeTruthy();
  });

  it("AdminTopBar shows only the module title on tab routes and a breadcrumb on deeper routes", () => {
    const { hook } = memoryLocation({ path: "/admin/money", static: true });
    render(
      React.createElement(I18nProvider, {
        locale: "en",
        includeAdmin: true,
        children: React.createElement(Router, {
          hook,
          children: React.createElement(AdminTopBar, {
            storeName: "Shop",
            location: "/admin/money",
            inboxCount: 0,
            onOpenSearch: () => undefined,
          }),
        }),
      }),
    );
    const nav = screen.getByRole("navigation", { name: "Where you are" });
    expect(within(nav).getByText("Money")).toBeTruthy();
    expect(within(nav).queryByText("Summary")).toBeNull();
    cleanup();

    render(
      React.createElement(I18nProvider, {
        locale: "en",
        includeAdmin: true,
        children: React.createElement(Router, {
          hook,
          children: React.createElement(AdminTopBar, {
            storeName: "Shop",
            location: "/admin/cash/courier",
            inboxCount: 0,
            onOpenSearch: () => undefined,
          }),
        }),
      }),
    );
    const detailNav = screen.getByRole("navigation", { name: "Where you are" });
    expect(within(detailNav).getByText("Money")).toBeTruthy();
    expect(within(detailNav).getByText("To collect")).toBeTruthy();
  });

  it("keeps the tab row non-shrinking (md:flex-none max-w-full) so actions wrap instead of clipping tabs (#777)", () => {
    for (const path of ["/admin/gift-boxes", "/admin/money", "/admin/products"]) {
      renderHeader(path);
      const nav = screen.getAllByRole("navigation", { name: "Section pages" })[0];
      const tabsWrapper = nav.parentElement?.parentElement;
      expect(tabsWrapper?.className).toContain("md:flex-none");
      expect(tabsWrapper?.className).toContain("max-w-full");
      expect(tabsWrapper?.className).not.toContain("md:flex-1");
      cleanup();
    }
  });
});
