import { describe, expect, it } from "vitest";
import cfg from "../../landing/platform-config.json";
import { renderLanding, renderSitemap, type PlatformConfig } from "@/lib/landing/render-landing";

const config = cfg as unknown as PlatformConfig;

describe("landing render", () => {
  it("renders every plan price from config in both locales", () => {
    for (const l of ["az", "ru"] as const) {
      const html = renderLanding(l, config);
      for (const p of config.plans) expect(html).toContain(`${p.price} ${config.currency}`);
      expect(html).toContain(`<html lang="${l}">`);
      expect(html).toContain('hreflang="x-default"');
    }
  });
  it("shows the yearly price (2 months free), unlimited products and no commission", () => {
    expect(config.plans.map((p) => p.price)).toEqual([19, 49, 99]);
    const az = renderLanding("az", config);
    for (const p of config.plans) expect(az).toContain(`${p.price * 10} ${config.currency}`);
    expect(az).toContain("Limitsiz məhsul");
    expect(renderLanding("ru", config)).toContain("Без комиссии");
  });
  it("escapes the brand", () => {
    const html = renderLanding("az", { ...config, brand: '<b>"x"</b>' });
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;b&gt;");
  });
  it("disables the call to action while sign-up is closed and links it when open", () => {
    expect(renderLanding("az", { ...config, signupOpen: false })).toContain('aria-disabled="true"');
    expect(renderLanding("az", { ...config, signupOpen: true, signupPath: "/signup" })).toContain('href="/signup"');
  });
  it("lists both landing pages in the sitemap", () => {
    const xml = renderSitemap(config);
    expect(xml).toContain(`https://${config.domain}/landing/`);
    expect(xml).toContain(`https://${config.domain}/landing/ru/`);
  });
});

describe("landing mockups follow the page language", () => {
  it.each(["az", "ru"] as const)("uses %s screenshots that exist on disk", async (l) => {
    const { existsSync } = await import("node:fs");
    const html = renderLanding(l, config);
    for (const name of ["counter", "dashboard"]) {
      expect(html).toContain(`/landing/img/${name}-${l}.jpg`);
      expect(existsSync(new URL(`../../landing/img/${name}-${l}.jpg`, import.meta.url))).toBe(true);
    }
  });
});
