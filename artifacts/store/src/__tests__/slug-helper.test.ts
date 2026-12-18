import { describe, it, expect } from "vitest";
import { generateSlug, slugFromTitle } from "@/lib/slug";
import { checkCategoryForm, categorySaveIssue } from "@/pages/admin/categories/category-save";
import { AdminApiError } from "@/lib/admin-fetch";

const az = (title: string) => [{ lang_code: "az", title }];

describe("slug helper", () => {
  it("turns Azerbaijani and Russian titles into Latin addresses", () => {
    expect(generateSlug("Çatdırılma şərtləri")).toBe("catdirilma-sertleri");
    expect(slugFromTitle("İsti Şokolad (250 q)")).toBe("isti-sokolad-250-q");
    expect(slugFromTitle("Доставка и оплата")).toBe("dostavka-i-oplata");
  });
  it("gives an empty address when nothing Latin is left, and never ends in a hyphen", () => {
    expect(slugFromTitle("你好")).toBe("");
    expect(slugFromTitle("a".repeat(59) + " b", 60)).toBe("a".repeat(59));
  });
});

describe("category form check", () => {
  it("fills an empty address from the name on a new category only", () => {
    expect(checkCategoryForm({ slug: "", translations: az("Şirniyyat") }, false)).toEqual({ slug: "sirniyyat", issue: null });
    expect(checkCategoryForm({ slug: "", translations: az("Şirniyyat") }, true)).toEqual({ slug: "", issue: "slugRequired" });
  });
  it("names the problem in plain keys", () => {
    expect(checkCategoryForm({ slug: "Bad Slug", translations: az("X") }, false).issue).toBe("slugInvalid");
    expect(checkCategoryForm({ slug: "", translations: az("你好") }, false).issue).toBe("slugRequired");
    expect(checkCategoryForm({ slug: "x", translations: [{ lang_code: "en", title: "X" }] }, false).issue).toBe("titleRequired");
  });
  it("maps server refusals to a known issue and hides unknown text", () => {
    expect(categorySaveIssue(new AdminApiError("conflict", 409))).toBe("slugTaken");
    expect(categorySaveIssue(new AdminApiError('[{"message":"Slug must contain only"}]', 400))).toBe("slugInvalid");
    expect(categorySaveIssue(new AdminApiError("Internal server error", 500))).toBeNull();
    expect(categorySaveIssue(new Error("boom"))).toBeNull();
  });
});
