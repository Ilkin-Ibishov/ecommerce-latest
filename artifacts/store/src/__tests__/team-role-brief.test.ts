import { describe, it, expect } from "vitest";
import { PERMISSIONS } from "@workspace/common";
import { roleBrief, seesLabels } from "@/pages/admin/team/role-brief";
import { TEMPLATES } from "./helpers/rbac-templates";

/** Smoke test 2026-12-22: the role summary must not list a module whose own page the role editor shows as closed. */
const t = (key: string) => (key === "Admin.Team.seesOnlyTabs" ? "{module}: only {tabs}" : key);

describe("role summary (Bu rolla işçi)", () => {
  it("names only the open tabs of a module whose own page the seller cannot open", () => {
    expect(seesLabels(t, roleBrief(TEMPLATES.seller))).toEqual([
      "Admin.Nav.counter",
      "Admin.Nav.orders",
      "Admin.Nav.products: only Admin.Nav.categories, Admin.Nav.giftBoxes",
      "Admin.Nav.inventory",
      "Admin.Nav.money: only Admin.Nav.cash, Admin.Nav.cashCourier, Admin.Nav.counterDebts",
      "Admin.Nav.customers: only Admin.Nav.comments",
    ]);
  });

  it("lists a module whole when its own page is open", () => {
    const brief = roleBrief(PERMISSIONS);
    expect(brief.sees.every((m) => m.onlyTabs === undefined)).toBe(true);
    expect(brief.notSees).toEqual([]);
  });

  it("keeps a module out of the summary when no tab of it opens", () => {
    expect(roleBrief(TEMPLATES.cashier).sees.map((m) => m.labelKey)).not.toContain("Admin.Nav.customers");
  });
});
