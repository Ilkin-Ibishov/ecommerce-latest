// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, cleanup, screen, within } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { I18nProvider } from "@/lib/i18n/context";
import { ModuleHeader } from "@/pages/admin/admin-layout/ModuleHeader";
import { headerRoute } from "@/pages/admin/admin-layout/module-chrome";
import { ModuleChromeContext } from "@/components/admin/module-chrome-context";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";

vi.mock("@/pages/admin/admin-layout/useNeedsYouCounts", () => ({ useNeedsYouCounts: () => ({}) }));

afterEach(cleanup);
// jsdom has no layout engine, so scrollIntoView is missing.
Element.prototype.scrollIntoView = vi.fn();

function renderHeader(path: string) {
  const route = headerRoute(path, "admin");
  if (!route) throw new Error("no module header for " + path);
  const { hook } = memoryLocation({ path, static: true });
  render(
    React.createElement(
      I18nProvider, { locale: "en", includeAdmin: true },
      React.createElement(Router, { hook },
        React.createElement(ModuleHeader, { route, setActionsSlot: () => undefined, setSubtitleSlot: () => undefined })),
    ),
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
});
