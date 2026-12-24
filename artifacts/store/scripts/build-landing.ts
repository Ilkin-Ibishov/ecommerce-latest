// Writes the static landing pages into public/landing before `vite build`. Run: node scripts/build-landing.ts
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderLanding, renderSitemap, type PlatformConfig } from "../src/lib/landing/render-landing.ts";
import { renderLegal } from "../src/lib/landing/render-legal.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cfg = JSON.parse(readFileSync(join(root, "landing/platform-config.json"), "utf8")) as PlatformConfig;
const domainOverride = process.env.VITE_PLATFORM_DOMAIN?.trim();
if (domainOverride) cfg.domain = domainOverride;
const apiOverride = process.env.VITE_API_URL?.trim();
if (apiOverride) cfg.apiBase = apiOverride;
const posthogKey = process.env.VITE_POSTHOG_KEY?.trim();
if (posthogKey) {
  cfg.posthogKey = posthogKey;
  cfg.posthogHost = process.env.VITE_POSTHOG_HOST?.trim() || "https://eu.i.posthog.com";
}
const out = join(root, "public/landing");
for (const [locale, dir] of [["az", out], ["ru", join(out, "ru")]] as const) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), renderLanding(locale, cfg));
  for (const kind of ["terms", "privacy"] as const) {
    mkdirSync(join(dir, kind), { recursive: true });
    writeFileSync(join(dir, kind, "index.html"), renderLegal(locale, kind, cfg));
  }
}
cpSync(join(root, "landing/img"), join(out, "img"), { recursive: true });
writeFileSync(join(out, "sitemap.xml"), renderSitemap(cfg));
writeFileSync(join(out, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: https://${cfg.domain}/landing/sitemap.xml\n`);
console.log("landing built:", out);
