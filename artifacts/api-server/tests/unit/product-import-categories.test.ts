import { describe, it, expect } from "vitest";
import { buildCategoryLookup, isNewCategory } from "../../src/services/product-import-categories";

const row = (id: string, slug: string, title: string, parent_id: string | null = null, position = 0) => ({
  id, slug, parent_id, position, category_translations: [{ title }],
});

describe("import category lookup (S12b)", () => {
  it("gives a plain shared name to the main category, whatever the row order", () => {
    const rows = [row("sub", "aksesuar-2", "Aksesuar", "main-a"), row("main-a", "geyim", "Geyim"), row("main-b", "aksesuar", "Aksesuar")];
    const { lookup } = buildCategoryLookup(rows);
    expect(lookup.categories.get("aksesuar")).toBe("main-b");
    expect(lookup.categories.get("geyim>aksesuar")).toBe("sub");
  });

  it("orders main categories by position, then slug, for a shared name", () => {
    const rows = [row("late", "b", "Ev", null, 2), row("early", "c", "Ev", null, 1)];
    expect(buildCategoryLookup(rows).lookup.categories.get("ev")).toBe("early");
  });

  it("lists a sub's names and its path as keys for its products", () => {
    const { keysById, lookup } = buildCategoryLookup([row("m", "geyim", "Geyim"), row("s", "koynek", "Köynəklər", "m")]);
    expect(keysById.get("s")).toEqual(["köynəklər", "geyim>köynəklər"]);
    expect(isNewCategory(lookup, "Geyim > Köynəklər")).toBe(false);
    expect(isNewCategory(lookup, "Geyim > Şalvarlar")).toBe(true);
  });
});
