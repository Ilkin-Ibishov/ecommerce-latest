import { describe, it, expect } from "vitest";
import { foldText, fuzzyScore } from "@/pages/admin/admin-layout/fuzzy";
import { isStaffAllowedAdminPath } from "@/pages/admin/admin-layout/nav";
import { MODULES, activeRoute, canSee, moduleHref, visibleModules } from "@/pages/admin/admin-layout/modules";
import { mobileTabKeys, mobileTabs, visibleQuickActions } from "@/pages/admin/admin-layout/nav-actions";
import { paletteEntries } from "@/pages/admin/admin-layout/palette-entries";

describe("admin shell: quick jump matching", () => {
  it("folds Azerbaijani and Russian letters so plain typing finds them", () => {
    expect(foldText("Sifarişlər")).toBe("sifarisler");
    expect(foldText("İdarəetmə")).toBe("idareetme");
    expect(fuzzyScore("sifaris", "Sifarişlər")).not.toBeNull();
    expect(fuzzyScore("ёлка", "Елка")).not.toBeNull();
  });

  it("ranks a prefix above a word start above scattered letters, and rejects non-matches", () => {
    const prefix = fuzzyScore("kas", "Kassa")!;
    const word = fuzzyScore("kas", "Pul kassası")!;
    const scattered = fuzzyScore("ksa", "Kassa")!;
    expect(prefix).toBeGreaterThan(word);
    expect(word).toBeGreaterThan(scattered);
    expect(fuzzyScore("xyz", "Kassa")).toBeNull();
  });
});

const tabs = (role: string | null) => visibleModules(role).flatMap((m) => m.tabs);

describe("admin shell: menu by role", () => {
  it("staff see no owner-only tab; the owner sees every tab", () => {
    expect(tabs("staff").some((tab) => tab.adminOnly)).toBe(false);
    expect(visibleModules("staff").map((m) => m.key)).toContain("till");
    expect(tabs("admin")).toHaveLength(MODULES.flatMap((m) => m.tabs).length);
  });

  it("the owner's modules keep the agreed order, Settings last", () => {
    expect(visibleModules("admin").map((m) => m.key)).toEqual(
      ["today", "till", "orders", "products", "stock", "money", "customers", "storefront", "settings"],
    );
    expect(visibleModules("staff").map((m) => m.key)).toEqual(["till", "orders", "products", "stock", "money"]);
  });

  it("quick actions and bar tabs for staff only lead to pages staff may open", () => {
    for (const a of visibleQuickActions("staff")) {
      expect(a.adminOnly).toBeUndefined();
      expect(isStaffAllowedAdminPath(a.href)).toBe(true);
    }
    for (const { href } of mobileTabs("staff")) expect(isStaffAllowedAdminPath(href)).toBe(true);
  });

  it("the phone bar is derived from the map: owner Today, Orders, Money; seller Till, Orders, Cash", () => {
    expect(mobileTabKeys("admin")).toEqual(["today", "orders", "money"]);
    expect(mobileTabs("admin").map((x) => x.href)).toEqual(["/admin", "/admin/orders", "/admin/money"]);
    expect(mobileTabs("staff").map((x) => [x.href, x.labelKey])).toEqual([
      ["/admin/counter", "Admin.Nav.counter"],
      ["/admin/orders", "Admin.Nav.orders"],
      ["/admin/cash", "Admin.Shell.tabCash"],
    ]);
  });

  it("staff may open every page their menu links to under gift boxes", () => {
    expect(isStaffAllowedAdminPath("/admin/gift-boxes")).toBe(true);
    expect(isStaffAllowedAdminPath("/admin/gift-boxes/abc")).toBe(true);
  });

  it("a module links to its first visible tab", () => {
    expect(moduleHref(visibleModules("admin").find((m) => m.key === "money")!)).toBe("/admin/money");
    expect(moduleHref(visibleModules("staff").find((m) => m.key === "money")!)).toBe("/admin/cash");
  });

  it("marks the deepest matching tab active, and Today only on /admin itself", () => {
    expect(activeRoute("/admin/cash/courier")?.tab.href).toBe("/admin/cash/courier");
    expect(activeRoute("/admin/cash")?.tab.href).toBe("/admin/cash");
    expect(activeRoute("/admin/orders/abc")?.module.key).toBe("orders");
    expect(activeRoute("/admin/counter/debts")?.module.key).toBe("money");
    expect(activeRoute("/admin/reports/losses")?.module.key).toBe("stock");
    expect(activeRoute("/admin")?.module.key).toBe("today");
    expect(activeRoute("/admin/unknown")).toBeNull();
  });
});

describe("admin shell: quick jump entries", () => {
  const t = (key: string) => key;
  it("lists every visible tab of every visible module, and Notifications", () => {
    for (const role of ["admin", "staff"]) {
      const hrefs = paletteEntries(role, t).filter((e) => e.kind === "page").map((e) => e.href);
      for (const tab of tabs(role)) expect(hrefs).toContain(tab.href);
      expect(hrefs).toContain("/admin/notifications");
      expect(new Set(hrefs).size).toBe(hrefs.length);
    }
  });

  it("keeps owner-only extras away from staff", () => {
    const staff = paletteEntries("staff", t).map((e) => e.href);
    expect(staff).not.toContain("/admin/cash/history");
    expect(staff).not.toContain("/admin/margins");
    expect(paletteEntries("admin", t).map((e) => e.href)).toContain("/admin/cash/history");
    expect(canSee("staff", { href: "/admin/notifications" })).toBe(true);
  });
});
