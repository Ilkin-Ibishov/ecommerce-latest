import { describe, it, expect } from "vitest";
import { PERMISSIONS } from "@workspace/common";
import { legacyAccess, type AdminAccess } from "@/lib/admin-access";
import { MODULES, canOpen, firstVisibleHref, visibleModules } from "@/pages/admin/admin-layout/modules";
import { mobileTabKeys, quickActions, visibleQuickActions } from "@/pages/admin/admin-layout/nav-actions";
import { TEMPLATES, role } from "./helpers/rbac-templates";

const OWNER = legacyAccess("admin");
const menu = (access: AdminAccess) =>
  Object.fromEntries(visibleModules(access).map((m) => [m.key, m.tabs.map((t) => t.href)]));

describe("#541 module map by permission (§9.5)", () => {
  it("each template sees exactly the modules and tabs its keys allow", () => {
    expect(TEMPLATES.manager).toHaveLength(22);
    expect(TEMPLATES.manager).toContain("sales.attribute");
    expect(Object.entries(TEMPLATES).filter(([name]) => name !== "manager").every(([, keys]) => !keys.includes("sales.attribute"))).toBe(true);
    expect(menu(role(TEMPLATES.seller))).toEqual({
      till: ["/admin/counter", "/admin/counter/sales"],
      orders: ["/admin/orders", "/admin/reservations", "/admin/returns", "/admin/courier-units"],
      products: ["/admin/categories", "/admin/gift-boxes"],
      stock: ["/admin/inventory", "/admin/receipts", "/admin/stocktakes", "/admin/suppliers"],
      money: ["/admin/cash", "/admin/money/receivable"],
      customers: ["/admin/comments"],
    });
    expect(menu(role(TEMPLATES.cashier))).toEqual({
      till: ["/admin/counter", "/admin/counter/sales"],
      orders: ["/admin/reservations", "/admin/returns"],
      products: ["/admin/gift-boxes"],
      stock: ["/admin/inventory", "/admin/receipts", "/admin/stocktakes", "/admin/suppliers"],
      money: ["/admin/cash", "/admin/money/receivable"],
    });
    expect(menu(role(TEMPLATES.order_desk))).toEqual({
      orders: ["/admin/orders", "/admin/reservations", "/admin/returns", "/admin/courier-units"],
      products: ["/admin/products", "/admin/brands", "/admin/gift-boxes"],
      stock: ["/admin/inventory", "/admin/receipts", "/admin/stocktakes", "/admin/suppliers"],
    });
    expect(menu(role(TEMPLATES.stockkeeper))).toEqual({
      products: ["/admin/products", "/admin/categories", "/admin/brands", "/admin/gift-boxes"],
      stock: ["/admin/inventory", "/admin/receipts", "/admin/stocktakes", "/admin/inventory/reorder", "/admin/suppliers"],
    });
    expect(menu(role(TEMPLATES.marketer))).toEqual({
      products: ["/admin/products", "/admin/brands"],
      customers: ["/admin/coupons", "/admin/comments"],
      storefront: ["/admin/banners", "/admin/pages"],
    });
    expect(menu(role(TEMPLATES.accountant))).toEqual({
      today: ["/admin"],
      till: ["/admin/counter", "/admin/counter/sales"],
      orders: ["/admin/orders", "/admin/reservations", "/admin/returns", "/admin/courier-units", "/admin/reports"],
      stock: ["/admin/reports/losses"],
      money: ["/admin/money", "/admin/cash", "/admin/money/receivable", "/admin/money/profit"],
    });
    const all = Object.fromEntries(MODULES.filter((m) => m.key !== "settings").map((m) => [m.key, m.tabs.map((t) => t.href)]));
    expect(menu(role(TEMPLATES.manager))).toEqual(all);
  });

  it("the owner sees everything, settings included; no employee sees an owner-only tab", () => {
    expect(menu(OWNER)).toEqual(Object.fromEntries(MODULES.map((m) => [m.key, m.tabs.map((t) => t.href)])));
    for (const keys of Object.values(TEMPLATES)) {
      expect(visibleModules(role(keys)).some((m) => m.key === "settings")).toBe(false);
    }
    expect(visibleModules(role(PERMISSIONS)).some((m) => m.key === "settings")).toBe(false);
  });

  it("BA-1: a Seller sees Receipts, Suppliers, Categories and Reviews; against an old API (legacy) not yet", () => {
    const tabs = (a: AdminAccess) => visibleModules(a).flatMap((m) => m.tabs.map((t) => t.href));
    for (const href of ["/admin/receipts", "/admin/suppliers", "/admin/categories", "/admin/comments"]) {
      expect(tabs(role(TEMPLATES.seller))).toContain(href);
      expect(tabs(legacyAccess("staff"))).not.toContain(href);
      expect(canOpen(legacyAccess("staff"), href)).toBe(false);
    }
  });

  it("an empty role sees nothing and has no home (the empty-role screen); the owner opens on Today", () => {
    expect(visibleModules(role([]))).toEqual([]);
    expect(firstVisibleHref(role([]))).toBeNull();
    expect(firstVisibleHref(OWNER)).toBe("/admin");
    expect(firstVisibleHref(role(TEMPLATES.seller))).toBe("/admin/counter");
    expect(firstVisibleHref(role(TEMPLATES.marketer))).toBe("/admin/products");
  });

  it("page gates: a typed address opens only with the route's key; unknown pages stay the owner's", () => {
    const desk = role(TEMPLATES.order_desk);
    expect(canOpen(desk, "/admin/orders/new")).toBe(true);
    expect(canOpen(role(TEMPLATES.accountant), "/admin/orders/new")).toBe(false);
    expect(canOpen(role(TEMPLATES.accountant), "/admin/orders/abc")).toBe(true);
    expect(canOpen(desk, "/admin/products/new")).toBe(false);
    expect(canOpen(role(TEMPLATES.marketer), "/admin/pages/new/edit")).toBe(true);
    expect(canOpen(role(["storefront.view"]), "/admin/pages/new/edit")).toBe(false);
    expect(canOpen(role(TEMPLATES.manager), "/admin/settings")).toBe(false);
    expect(canOpen(role(TEMPLATES.manager), "/admin/unknown")).toBe(false);
    expect(canOpen(OWNER, "/admin/unknown")).toBe(true);
    expect(canOpen(role([]), "/admin/notifications")).toBe(true);
    expect(canOpen(role(TEMPLATES.accountant), "/admin/cash/history")).toBe(true);
    expect(canOpen(role(TEMPLATES.seller), "/admin/cash/history")).toBe(false);
  });

  it("quick actions and the phone bar follow the same keys", () => {
    expect(visibleQuickActions(role(TEMPLATES.marketer)).map((a) => a.id)).toEqual([]);
    expect(visibleQuickActions(role(TEMPLATES.stockkeeper)).map((a) => a.id)).toEqual(["receive", "stock", "count", "reorder"]);
    expect(visibleQuickActions(OWNER)).toHaveLength(quickActions.length);
    expect(mobileTabKeys(role(TEMPLATES.seller))).toEqual(["till", "orders", "money"]);
    expect(mobileTabKeys(role(TEMPLATES.marketer))).toEqual(["products", "customers", "storefront"]);
    expect(mobileTabKeys(OWNER)).toEqual(["today", "orders", "money"]);
  });
});
