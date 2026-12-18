import { describe, it, expect } from "vitest";
import { foldText, fuzzyScore } from "@/pages/admin/admin-layout/fuzzy";
import { isStaffAllowedAdminPath } from "@/pages/admin/admin-layout/nav";
import { canSee, visibleModules } from "@/pages/admin/admin-layout/modules";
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

describe("admin shell: quick actions and phone bar", () => {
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
