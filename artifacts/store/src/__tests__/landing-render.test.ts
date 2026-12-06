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
