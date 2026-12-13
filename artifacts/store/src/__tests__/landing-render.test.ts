import { describe, expect, it } from "vitest";
import cfg from "../../landing/platform-config.json";
import { renderLanding, renderSitemap, legalPath, type PlatformConfig } from "@/lib/landing/render-landing";
import { renderLegal } from "@/lib/landing/render-legal";
import { LEGAL } from "@/lib/landing/legal-copy";
import { COPY } from "@/lib/landing/copy";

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
  it("shows the Satio wordmark, favicon and brand colour on landing and legal pages", async () => {
    const { existsSync } = await import("node:fs");
    const pages = [renderLanding("az", config), renderLanding("ru", config), renderLegal("az", "terms", config)];
    for (const html of pages) {
      expect(html).toContain('<img src="/landing/img/satio-wordmark.svg" alt="Satio"');
      expect(html).toContain('href="/landing/img/favicon.svg"');
      expect(html).toContain('<meta name="theme-color" content="#0F766E">');
    }
    for (const f of ["satio-wordmark.svg", "favicon.svg"]) expect(existsSync(new URL(`../../landing/img/${f}`, import.meta.url))).toBe(true);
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

describe("landing legal pages and sign-up consent", () => {
  it("links Terms and Privacy from the footer and the sign-up form, with a required checkbox", () => {
    for (const l of ["az", "ru"] as const) {
      const html = renderLanding(l, { ...config, signupOpen: true, signupPath: "/signup" });
      expect(html).toContain(`href="${legalPath(l, "terms")}"`);
      expect(html).toContain(`href="${legalPath(l, "privacy")}"`);
      expect(html).toMatch(/<input name="terms" type="checkbox" required>/);
      expect(html).toContain("accepted_terms:true");
    }
  });
  it("renders all four legal pages with a draft notice and no unfilled markup", () => {
    for (const l of ["az", "ru"] as const) {
      for (const k of ["terms", "privacy"] as const) {
        const html = renderLegal(l, k, config);
        expect(html).toContain(`<html lang="${l}">`);
        expect(html).toContain('role="note"');
        expect(html).toContain(LEGAL[l].docs[k].title);
        expect(html).not.toContain("undefined");
      }
    }
  });
  it("lists the legal pages in the sitemap", () => {
    const xml = renderSitemap(config);
    for (const l of ["az", "ru"] as const) for (const k of ["terms", "privacy"] as const) expect(xml).toContain(legalPath(l, k));
  });
  it("shows a consent message in both locales", () => {
    expect(COPY.az.form.terms_required).toBeTruthy();
    expect(COPY.ru.form.terms_required).toBeTruthy();
  });
});

describe("landing sign-up code resend", () => {
  it.each(["az", "ru"] as const)("offers a resend button with cooldown that re-posts the OTP (%s)", (l) => {
    const html = renderLanding(l, { ...config, signupOpen: true, signupPath: "/signup" });
    expect(html).toContain('id="rs"');
    expect(html).toContain(COPY[l].form.resend);
    expect(html).toContain('R.hidden=false;cool(30)');
    expect(html).toContain('post("/public/signup/otp",{phone:phone}).then(function(r){if(r.s>=400){R.disabled=false');
  });
  it("disables the submit button and shows a loading state until the response returns", () => {
    const html = renderLanding("az", { ...config, signupOpen: true, signupPath: "/signup" });
    expect(html).toContain('B.disabled=true;ld(B,1)');
    expect(html).toContain('B.disabled=false;ld(B,0)');
    expect(html).toContain('ld(R,1)');
    expect(html).toContain('.btn.ld::after');
  });
});
