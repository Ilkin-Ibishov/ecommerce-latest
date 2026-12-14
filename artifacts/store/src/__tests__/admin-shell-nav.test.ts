import { describe, it, expect } from "vitest";
import { foldText, fuzzyScore } from "@/pages/admin/admin-layout/fuzzy";
import { activeNavHref, groupNavItems, isStaffAllowedAdminPath, navItems, visibleNavItems } from "@/pages/admin/admin-layout/nav";
import { mobileTabs, visibleQuickActions } from "@/pages/admin/admin-layout/nav-actions";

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

describe("admin shell: menu by role", () => {
  it("staff see no owner-only item; the owner sees every item", () => {
    const staff = visibleNavItems("staff");
    expect(staff.some((i) => i.adminOnly)).toBe(false);
    expect(staff.map((i) => i.href)).toContain("/admin/counter");
    expect(visibleNavItems("admin")).toHaveLength(navItems.length);
  });

  it("quick actions for staff only lead to pages staff may open", () => {
    for (const a of visibleQuickActions("staff")) {
      expect(a.adminOnly).toBeUndefined();
      expect(isStaffAllowedAdminPath(a.href)).toBe(true);
    }
    const staffTabs = mobileTabs("staff").map((tab) => tab.href);
    for (const href of staffTabs) expect(isStaffAllowedAdminPath(href)).toBe(true);
  });

  it("staff may open every page their menu links to under gift boxes", () => {
    expect(isStaffAllowedAdminPath("/admin/gift-boxes")).toBe(true);
    expect(isStaffAllowedAdminPath("/admin/gift-boxes/abc")).toBe(true);
  });

  it("marks the deepest matching item active, and Today only on /admin itself", () => {
    expect(activeNavHref("/admin/cash/courier")).toBe("/admin/cash/courier");
    expect(activeNavHref("/admin/cash")).toBe("/admin/cash");
    expect(activeNavHref("/admin/orders/abc")).toBe("/admin/orders");
    expect(activeNavHref("/admin")).toBe("/admin");
    expect(activeNavHref("/admin/unknown")).toBeNull();
  });

  it("groups keep every visible item exactly once", () => {
    const items = visibleNavItems("admin");
    const grouped = groupNavItems(items).flatMap((g) => g.items);
    expect(grouped.map((i) => i.href).sort()).toEqual(items.map((i) => i.href).sort());
  });
});
