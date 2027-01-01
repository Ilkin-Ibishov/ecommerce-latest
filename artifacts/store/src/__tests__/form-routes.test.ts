import { describe, it, expect } from "vitest";
import { isFormRoute } from "@/pages/admin/admin-layout/form-routes";

// #943 A7: form pages hide the phone's bottom menu; lists and detail pages keep it.
describe("isFormRoute", () => {
  it("matches the form pages", () => {
    for (const p of ["/admin/products/new", "/admin/products/abc/edit", "/admin/orders/new?from=1", "/admin/returns/new?sale=12", "/admin/team/roles/new", "/admin/team/roles/r1", "/admin/pages/p1/edit"]) {
      expect(isFormRoute(p)).toBe(true);
    }
  });

  it("leaves lists and detail pages alone", () => {
    for (const p of ["/admin", "/admin/products", "/admin/orders", "/admin/orders/o1", "/admin/returns", "/admin/returns/r1", "/admin/gift-boxes", "/admin/gift-boxes/g1", "/admin/team/roles"]) {
      expect(isFormRoute(p)).toBe(false);
    }
  });
});
