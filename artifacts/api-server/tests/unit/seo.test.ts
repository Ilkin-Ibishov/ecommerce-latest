import { describe, it, expect } from "vitest";
import { buildRobots, buildSitemap } from "../../src/lib/seo";

describe("seo builders", () => {
  it("robots disallows everything without a store", () => {
    expect(buildRobots(null)).toContain("Disallow: /\n");
    expect(buildRobots(null)).not.toContain("Sitemap");
  });
  it("robots points at the host's sitemap and hides admin", () => {
    const r = buildRobots("https://a.example.com");
    expect(r).toContain("Sitemap: https://a.example.com/sitemap.xml");
    expect(r).toContain("Disallow: /admin");
  });
  it("sitemap lists every locale with the given origin and escapes", () => {
    const x = buildSitemap({ origin: "https://a.example.com", productSlugs: ["p&1"], categorySlugs: ["c1"], pageSlugs: ["about"] });
    expect(x).toContain("<loc>https://a.example.com/az/products/p&amp;1</loc>");
    expect(x).toContain("<loc>https://a.example.com/ru/categories/c1</loc>");
    expect(x).toContain("<loc>https://a.example.com/en/page/about</loc>");
    expect(x).not.toContain("<loc>http://");
  });
});
