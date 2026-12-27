import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { MODULES, activeRoute, activeRouteFor, moduleHref, visibleModules, PALETTE_EXTRAS, canSee } from "@/pages/admin/admin-layout/modules";
import { legacyAccess, type AdminAccess } from "@/lib/admin-access";

// #541: the owner, and a seller against an API without /admin/me (legacy: today's menu, unchanged).
const OWNER = legacyAccess("admin");
const SELLER = legacyAccess("staff");

// NAV-1 AC1: the menu before this slice (navItems on main 47ce2294), kept here as a fixed list.
const OLD_MENU = [
  "/admin", "/admin/notifications", "/admin/counter", "/admin/orders", "/admin/reservations", "/admin/returns",
  "/admin/courier-units", "/admin/gift-boxes", "/admin/money", "/admin/cash", "/admin/cash/courier",
  "/admin/counter/debts", "/admin/cash/history", "/admin/margins", "/admin/reports/losses", "/admin/products",
  "/admin/categories", "/admin/brands", "/admin/inventory", "/admin/receipts", "/admin/stocktakes", "/admin/suppliers",
  "/admin/users", "/admin/coupons", "/admin/comments", "/admin/banners", "/admin/pages", "/admin/audit", "/admin/plan",
  "/admin/settings",
];

const tabsOf = (access: AdminAccess, key: string) =>
  visibleModules(access).find((m) => m.key === key)?.tabs.map((t) => t.href);

describe("NAV-1 module map", () => {
  it("AC1: every old menu page except the bell's belongs to exactly one module", () => {
    for (const href of OLD_MENU.filter((h) => h !== "/admin/notifications")) {
      expect(activeRoute(href), href).not.toBeNull();
    }
    expect(activeRoute("/admin/notifications")).toBeNull();
    const hrefs = MODULES.flatMap((m) => m.tabs.map((t) => t.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("the owner sees ten modules in the spec's order (Team since #542), settings pinned last", () => {
    const keys = visibleModules(OWNER).map((m) => m.key);
    expect(keys).toEqual(["today", "till", "orders", "products", "stock", "money", "customers", "storefront", "team", "settings"]);
    expect(visibleModules(OWNER).at(-1)?.pinned).toBe(true);
  });

  it("staff see no owner-only tab; the owner sees every tab", () => {
    const tabs = (access: AdminAccess) => visibleModules(access).flatMap((m) => m.tabs);
    expect(tabs(SELLER).some((tab) => tab.owner)).toBe(false);
    expect(tabs(OWNER)).toHaveLength(MODULES.flatMap((m) => m.tabs).length);
  });

  it("a module links to its first visible tab", () => {
    expect(moduleHref(visibleModules(OWNER).find((m) => m.key === "money")!)).toBe("/admin/money");
    expect(moduleHref(visibleModules(SELLER).find((m) => m.key === "money")!)).toBe("/admin/cash");
  });

  it("every tab and owned prefix is a route in App.tsx", () => {
    const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
    const paths = [...app.matchAll(/path="([^"]+)"/g)].map((m) => m[1]);
    for (const tab of MODULES.flatMap((m) => m.tabs)) {
      expect(paths, tab.href).toContain(tab.href);
      for (const prefix of tab.also ?? []) {
        expect(paths.some((p) => p === prefix || p.startsWith(`${prefix}/`)), prefix).toBe(true);
      }
    }
  });

  it("AC4: a seller sees exactly the spec's modules and tabs, with no main action they cannot open", () => {
    expect(visibleModules(SELLER).map((m) => m.key)).toEqual(["till", "orders", "products", "stock", "money"]);
    expect(tabsOf(SELLER, "till")).toEqual(["/admin/counter", "/admin/counter/sales"]);
    expect(tabsOf(SELLER, "orders")).toEqual(["/admin/orders", "/admin/reservations", "/admin/returns", "/admin/courier-units"]);
    expect(tabsOf(SELLER, "products")).toEqual(["/admin/gift-boxes"]);
    expect(tabsOf(SELLER, "stock")).toEqual(["/admin/inventory", "/admin/stocktakes"]);
    expect(tabsOf(SELLER, "money")).toEqual(["/admin/cash", "/admin/money/receivable"]);
    const staff = visibleModules(SELLER);
    expect(staff.find((m) => m.key === "products")?.action).toBeUndefined();
    expect(staff.find((m) => m.key === "stock")?.action).toBeUndefined();
    expect(moduleHref(staff.find((m) => m.key === "products")!)).toBe("/admin/gift-boxes");
  });

  it("filters by the enabled modules (MOD-1 hook)", () => {
    expect(visibleModules(OWNER, ["stock", "settings"]).map((m) => m.key)).toEqual(["stock", "settings"]);
  });

  it("AC3: the longest prefix decides the module and the tab", () => {
    const at = (p: string) => { const r = activeRoute(p); return r && `${r.module.key}:${r.tab.href}`; };
    expect(at("/admin/receipts")).toBe("stock:/admin/receipts");
    expect(at("/admin/receipts/abc")).toBe("stock:/admin/receipts");
    expect(at("/admin/counter/debts")).toBe("money:/admin/money/receivable");
    expect(at("/admin/counter/customers/abc")).toBe("money:/admin/money/receivable");
    expect(at("/admin/counter/receipt/abc")).toBe("till:/admin/counter/sales");
    expect(at("/admin/reports/losses")).toBe("stock:/admin/reports/losses");
    expect(at("/admin/reports")).toBe("orders:/admin/reports");
    expect(at("/admin/margins")).toBe("money:/admin/money/profit");
    expect(at("/admin/money/profit")).toBe("money:/admin/money/profit");
    expect(at("/admin/cash/history")).toBe("money:/admin/cash");
    expect(at("/admin/gift-boxes/abc")).toBe("products:/admin/gift-boxes");
    expect(at("/admin/inventory/reorder")).toBe("stock:/admin/inventory/reorder");
    expect(at("/admin/orders?status=pending")).toBe("orders:/admin/orders");
    expect(at("/admin")).toBe("today:/admin");
    expect(at("/admin/cash/courier")).toBe("money:/admin/money/receivable");
    expect(at("/admin/money/receivable")).toBe("money:/admin/money/receivable");
    expect(at("/admin/orders/abc")).toBe("orders:/admin/orders");
    expect(at("/admin/orders/")).toBe("orders:/admin/orders");
    expect(at("/admin/")).toBe("today:/admin");
    expect(at("/admin/unknown")).toBeNull();
  });

  it("activeRouteFor only considers the modules the role sees", () => {
    const r = activeRouteFor("/admin/inventory/reorder", SELLER);
    expect(r && `${r.module.key}:${r.tab.href}`).toBe("stock:/admin/inventory");
    expect(activeRouteFor("/admin/inventory/reorder", OWNER)?.tab.href).toBe("/admin/inventory/reorder");
  });

  it("palette extras keep the pages that left the menu, by today's role rule", () => {
    expect(PALETTE_EXTRAS.filter((p) => canSee(SELLER, p)).map((p) => p.href)).toEqual(["/admin/notifications"]);
    expect(PALETTE_EXTRAS.filter((p) => canSee(OWNER, p))).toHaveLength(2);
  });

  it("places the low_stock badge on the stock list tab rather than reorder (#753)", () => {
    const stockTabs = MODULES.find((m) => m.key === "stock")!.tabs;
    expect(stockTabs.find((t) => t.href === "/admin/inventory")?.badge).toBe("low_stock");
    expect(stockTabs.find((t) => t.href === "/admin/inventory/reorder")?.badge).toBeUndefined();
  });
});
