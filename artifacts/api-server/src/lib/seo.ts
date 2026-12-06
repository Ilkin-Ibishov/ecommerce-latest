/** Pure builders for per-host robots.txt and sitemap.xml (design note multi-tenancy-t4-t5 §2). */

export const SEO_LOCALES = ["az", "ru", "en"] as const;

export interface SitemapInput {
  origin: string; // https://shop.example.com, no trailing slash
  productSlugs: string[];
  categorySlugs: string[];
  pageSlugs: string[];
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function buildRobots(origin: string | null): string {
  if (!origin) return "User-agent: *\nDisallow: /\n";
  return `User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: ${origin}/sitemap.xml\n`;
}

export function buildSitemap({ origin, productSlugs, categorySlugs, pageSlugs }: SitemapInput): string {
  const paths: string[] = [];
  for (const l of SEO_LOCALES) {
    paths.push(`/${l}`, `/${l}/products`, `/${l}/categories`);
    for (const s of categorySlugs) paths.push(`/${l}/categories/${s}`);
    for (const s of productSlugs) paths.push(`/${l}/products/${s}`);
    for (const s of pageSlugs) paths.push(`/${l}/page/${s}`);
  }
  const urls = paths.map((p) => `<url><loc>${esc(origin + encodeURI(p))}</loc></url>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>\n`;
}
