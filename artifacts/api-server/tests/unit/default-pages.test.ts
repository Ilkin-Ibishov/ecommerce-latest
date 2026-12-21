import { describe, it, expect } from "vitest";
import { DEFAULT_PAGES, DEFAULT_PAGE_SLUGS } from "../../src/lib/platform/default-pages-content";
import { defaultPagesExist, seedDefaultPages } from "../../src/lib/platform/default-pages";

function fakeDb() {
  const upserts: Array<{ table: string; rows: any[]; opts: any }> = [];
  const pages = DEFAULT_PAGE_SLUGS.map((slug, i) => ({ id: `id-${i}`, slug }));
  const db = {
    from: (table: string) => ({
      upsert: async (rows: any[], opts: any) => { upserts.push({ table, rows, opts }); return { error: null }; },
      select: () => ({ eq: () => ({ in: async () => ({ data: pages, error: null }) }) }),
    }),
  };
  return { db, upserts };
}

describe("default store pages", () => {
  it("has a non-empty title and body for every slug and locale", () => {
    for (const slug of DEFAULT_PAGE_SLUGS) {
      for (const locale of ["az", "ru", "en"] as const) {
        const t = DEFAULT_PAGES[slug][locale];
        expect(t.title.trim().length).toBeGreaterThan(0);
        expect(t.title.length).toBeLessThanOrEqual(200);
        expect(t.html.trim().length).toBeGreaterThan(20);
        expect(t.html).not.toMatch(/<script/i);
      }
    }
  });

  it("slugs are valid page slugs and cover delivery, returns, terms, privacy", () => {
    expect(DEFAULT_PAGE_SLUGS).toEqual(["delivery", "returns", "terms", "privacy"]);
    for (const s of DEFAULT_PAGE_SLUGS) expect(s).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  });

  it("seeds published footer pages and 3 translations each, never overwriting existing rows", async () => {
    const { db, upserts } = fakeDb();
    await seedDefaultPages(db, "store-1");
    const pageUp = upserts.find((u) => u.table === "pages")!;
    const trUp = upserts.find((u) => u.table === "page_translations")!;
    expect(pageUp.rows).toHaveLength(4);
    expect(pageUp.rows.every((r) => r.store_id === "store-1" && r.published && r.show_in_footer)).toBe(true);
    expect(pageUp.opts).toEqual({ onConflict: "store_id,slug", ignoreDuplicates: true });
    expect(trUp.rows).toHaveLength(12);
    expect(trUp.rows.every((r) => r.store_id === "store-1" && r.title && r.content)).toBe(true);
    expect(trUp.opts).toEqual({ onConflict: "page_id,locale", ignoreDuplicates: true });
  });

  it("reports pages missing until all four exist", async () => {
    const mk = (n: number) => ({ from: () => ({ select: () => ({ eq: () => ({ in: async () => ({ data: Array(n).fill({ slug: "x" }), error: null }) }) }) }) });
    expect(await defaultPagesExist(mk(3), "s")).toBe(false);
    expect(await defaultPagesExist(mk(4), "s")).toBe(true);
  });
});
