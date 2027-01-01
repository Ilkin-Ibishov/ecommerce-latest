import { describe, expect, it } from "vitest";
import { JSDOM } from "jsdom";
import cfg from "../../landing/platform-config.json";
import { renderLanding, renderSitemap, legalPath, type PlatformConfig } from "@/lib/landing/render-landing";
import { renderLegal } from "@/lib/landing/render-legal";
import { LEGAL } from "@/lib/landing/legal-copy";
import { COPY } from "@/lib/landing/copy";

const config = cfg as unknown as PlatformConfig;

describe("landing render", () => {
  it("shows the plans without any price in both locales (owner 2026-12-21)", () => {
    for (const l of ["az", "ru"] as const) {
      const html = renderLanding(l, config);
      for (const p of config.plans) {
        expect(html).toContain(`<h3>${COPY[l].planNames[p.id]}</h3>`);
        expect(html).toContain(COPY[l].planFor[p.id]);
        expect(html).not.toContain(`${p.price} ${config.currency}`);
        expect(html).not.toContain(`${p.price * 10} ${config.currency}`);
      }
      expect(html).not.toContain(config.currency);
      expect(html).toContain(COPY[l].priceNote);
      expect(html).toContain(`<html lang="${l}">`);
      expect(html).toContain('hreflang="x-default"');
    }
  });
  it("keeps unlimited products and no commission on the plans", () => {
    expect(config.plans.map((p) => p.price)).toEqual([19, 49, 99]);
    expect(renderLanding("az", config)).toContain("Limitsiz məhsul");
    expect(renderLanding("ru", config)).toContain("Без комиссии");
  });
  it("gives each plan a trial button while sign-up is open, none while closed", () => {
    const open = renderLanding("az", { ...config, signupOpen: true, signupPath: "#start" });
    expect(open.split(`href="#start">${COPY.az.planTry}</a>`).length - 1).toBe(config.plans.length);
    expect(renderLanding("az", { ...config, signupOpen: false })).not.toContain(COPY.az.planTry);
  });
  it("shows a WhatsApp quote button per plan only when a number is set", () => {
    expect(renderLanding("az", { ...config, contactWhatsapp: "" })).not.toContain("wa.me");
    for (const l of ["az", "ru"] as const) {
      const html = renderLanding(l, { ...config, contactWhatsapp: "+994 50 123 45 67" });
      expect(html.split("https://wa.me/994501234567?text=").length - 1).toBe(config.plans.length);
      expect(html).toContain(COPY[l].planQuote);
      expect(html).toContain(encodeURIComponent(COPY[l].quoteMessage(config.brand, COPY[l].planNames.pro)));
      expect(html).toContain('target="_blank" rel="noopener"');
    }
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

describe("landing QA fixes (D1-D5, D7)", () => {
  it("hides [hidden] controls even when .btn or .su label sets display (D1)", () => {
    const html = renderLanding("az", config);
    expect(html).toContain("[hidden]{display:none!important}");
    expect(html).toMatch(/<button[^>]*id="rs"[^>]*hidden>[^<]+<\/button>/);
    expect(html).toMatch(/<label[^>]*id="cw"[^>]*hidden>/);
  });

  it("uses Russian pluralization for plan limits and trial days (D3)", () => {
    const ru = renderLanding("ru", config);
    expect(ru).toContain("1 точка продаж");
    expect(ru).toContain("3 точки продаж");
    expect(ru).toContain("2 аккаунта сотрудников");
    expect(ru).toContain("5 аккаунтов сотрудников");
    expect(ru).toContain("15 аккаунтов сотрудников");
    expect(ru).toContain("14 дней бесплатно");
    expect(ru).not.toContain("1 точек");
    expect(ru).not.toContain("3 точек");
    expect(ru).not.toContain("2 аккаунтов");
  });

  it("uses nominative legal titles in RU footer while keeping instrumental in consent checkbox (D4)", () => {
    const ru = renderLanding("ru", config);
    expect(ru).toMatch(/<footer>[\s\S]*>Условия использования<\/a> · <a [^>]+>Политика конфиденциальности<\/a>/);
    expect(ru).toContain("Условиями использования</a> и <a");
    expect(ru).toContain("Политикой конфиденциальности</a>.");
  });

  it("uses the configured domain instead of placeholder .platforma text (D5)", () => {
    const cfgTest = { ...config, domain: "test.satio.website" };
    const az = renderLanding("az", cfgTest);
    const ru = renderLanding("ru", cfgTest);
    expect(az).toContain("adiniz.test.satio.website");
    expect(az).not.toContain("adiniz.platforma");
    expect(ru).toContain("вашеимя.test.satio.website");
    expect(ru).not.toContain("вашеимя.платформа");
  });

  it("keeps the header pricing link visible on mobile viewports (D7)", () => {
    const html = renderLanding("az", config);
    expect(html).not.toContain(".np{display:none}");
    expect(html).toContain('href="#pricing"');
  });

  it("validates per-field, highlights & focuses invalid input, accepts AZ store names, and clears stale errors on edit (D2, Q1)", () => {
    const html = renderLanding("az", config);
    const dom = new JSDOM(html, { runScripts: "dangerously", url: `https://${config.domain}/landing/` });
    const doc = dom.window.document;
    const form = doc.getElementById("su") as HTMLFormElement;
    const name = form.elements.namedItem("name") as HTMLInputElement;
    const slug = form.elements.namedItem("slug") as HTMLInputElement;
    const phone = form.elements.namedItem("phone") as HTMLInputElement;
    const terms = form.elements.namedItem("terms") as HTMLInputElement;
    const status = doc.getElementById("sm")!;
    const submit = () => form.dispatchEvent(new dom.window.Event("submit", { cancelable: true }));

    expect(name.getAttribute("aria-invalid")).toBe("false");
    expect(slug.getAttribute("aria-invalid")).toBe("false");

    submit();
    expect(status.textContent).toBe(COPY.az.form.nameRequired);
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(name.getAttribute("aria-describedby")).toBe("sm");
    expect(doc.activeElement).toBe(name);

    name.value = "Test Mağaza";
    name.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    expect(name.getAttribute("aria-invalid")).toBe("false");
    expect(status.textContent).toBe("");

    slug.value = "";
    submit();
    expect(status.textContent).toBe(COPY.az.form.slugRequired);
    expect(slug.getAttribute("aria-invalid")).toBe("true");
    expect(doc.activeElement).toBe(slug);

    slug.value = "a--b";
    submit();
    expect(status.textContent).toBe(COPY.az.form.invalid);
    expect(slug.getAttribute("aria-invalid")).toBe("true");

    slug.value = "Test Shop_1";
    slug.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    expect(slug.value).toBe("testshop1");
    expect(slug.getAttribute("aria-invalid")).toBe("false");
    expect(status.textContent).toBe("");

    submit();
    expect(status.textContent).toBe(COPY.az.form.phoneRequired);
    expect(phone.getAttribute("aria-invalid")).toBe("true");

    phone.value = "+99450123";
    submit();
    expect(status.textContent).toBe(COPY.az.form.badPhone);

    phone.value = "+994501234567";
    phone.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    expect(status.textContent).toBe("");

    submit();
    expect(status.textContent).toBe(COPY.az.form.terms_required);
    expect(terms.getAttribute("aria-invalid")).toBe("true");

    terms.checked = true;
    terms.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    expect(terms.getAttribute("aria-invalid")).toBe("false");
    expect(status.textContent).toBe("");
    dom.window.close();
  }, 15_000);

  it("keeps Azerbaijani letters in the slug as Latin letters, typed in the name or the slug field", () => {
    const dom = new JSDOM(renderLanding("az", config), { runScripts: "dangerously", url: `https://${config.domain}/landing/` });
    const w = dom.window;
    const form = w.document.getElementById("su") as HTMLFormElement;
    const name = form.elements.namedItem("name") as HTMLInputElement;
    const slug = form.elements.namedItem("slug") as HTMLInputElement;
    const typeName = (v: string) => {
      name.value = v;
      name.dispatchEvent(new w.Event("input", { bubbles: true }));
      return slug.value;
    };
    expect(typeName("QA Test Mağaza")).toBe("qa-test-magaza");
    expect(typeName("Çiçək Şöbəsi")).toBe("cicek-sobesi");
    expect(typeName("Gül Dünyası")).toBe("gul-dunyasi");
    expect(typeName("İlkin Ərzaq")).toBe("ilkin-erzaq");
    slug.value = "ağac-ev";
    slug.dispatchEvent(new w.Event("input", { bubbles: true }));
    expect(slug.value).toBe("agac-ev");
  });
  it("strips trailing hyphens on 30-char slug autofill, enforces 6-digit OTP, clears prior errors on resend, and surfaces 429 on slug-check", async () => {
    const html = renderLanding("az", config);
    const dom = new JSDOM(html, { runScripts: "dangerously", url: `https://${config.domain}/landing/` });
    const w = dom.window;
    const doc = w.document;
    const form = doc.getElementById("su") as HTMLFormElement;
    const name = form.elements.namedItem("name") as HTMLInputElement;
    const slug = form.elements.namedItem("slug") as HTMLInputElement;
    const phone = form.elements.namedItem("phone") as HTMLInputElement;
    const code = form.elements.namedItem("code") as HTMLInputElement;
    const terms = form.elements.namedItem("terms") as HTMLInputElement;
    const resend = doc.getElementById("rs") as HTMLButtonElement;
    const status = doc.getElementById("sm")!;
    const submit = () => form.dispatchEvent(new w.Event("submit", { cancelable: true }));

    try {
      // 30th char would be "-" after replacing space; must strip trailing "-"
      name.value = "a".repeat(29) + " b";
      name.dispatchEvent(new w.Event("input", { bubbles: true }));
      expect(slug.value).toBe("a".repeat(29));

      slug.value = "valid-shop";
      slug.dispatchEvent(new w.Event("input", { bubbles: true }));
      phone.value = "+994501234567";
      terms.checked = true;

      let step = 0;
      (w as unknown as { fetch: typeof fetch }).fetch = (async (url: string) => {
        step += 1;
        if (step === 1) return { status: 429, json: async () => ({ error: "Too many" }) } as Response;
        if (String(url).includes("slug-check")) return { status: 200, json: async () => ({ available: true }) } as Response;
        if (step === 3) return { status: 200, json: async () => ({ success: true }) } as Response;
        if (step === 4) return { status: 400, json: async () => ({ reason: "invalid_code" }) } as Response;
        return { status: 409, json: async () => ({ reason: "phone_used" }) } as Response;
      }) as typeof fetch;

      submit();
      await new Promise((r) => setTimeout(r, 20));
      expect(status.textContent).toBe(COPY.az.form.wait);

      submit();
      await new Promise((r) => setTimeout(r, 20));
      expect(status.textContent).toBe(COPY.az.form.codeSent);

      code.value = "12345";
      submit();
      expect(status.textContent).toBe(COPY.az.form.badCode);
      expect(code.getAttribute("aria-invalid")).toBe("true");

      code.value = "000000";
      submit();
      await new Promise((r) => setTimeout(r, 20));
      expect(code.getAttribute("aria-invalid")).toBe("true");

      resend.disabled = false;
      resend.click();
      await new Promise((r) => setTimeout(r, 20));
      expect(code.getAttribute("aria-invalid")).toBe("false");
      expect(code.hasAttribute("aria-describedby")).toBe(false);
      expect(phone.getAttribute("aria-invalid")).toBe("true");
      expect(status.textContent).toBe(COPY.az.form.phone_used);
    } finally {
      w.close();
    }
  }, 15_000);
});

describe("landing QA Pass 1 polish (#762)", () => {
  it("renders high-contrast validation error styling and dark image decode placeholders", () => {
    const html = renderLanding("ru", config);
    expect(html).toContain(".su .er{color:#fff;background:#7f1d1d;");
    expect(html).toContain(".fr img{display:block;width:100%;height:auto;border-radius:20px;background:#1e293b}");
    expect(html).toContain('<img src="/landing/img/counter-ru.jpg" width="750" height="1624" decoding="sync" fetchpriority="high"');
    expect(html).toContain('<img src="/landing/img/dashboard-ru.jpg" width="750" height="1624" decoding="sync" fetchpriority="high"');
  });

  it("renders the Russian consent checkbox label without a space before the period", () => {
    const dom = new JSDOM(renderLanding("ru", config));
    try {
      const label = dom.window.document.querySelector("label.ck span");
      expect(label?.textContent).toMatch(/Политикой конфиденциальности\.$/);
    } finally {
      dom.window.close();
    }
  });
});
