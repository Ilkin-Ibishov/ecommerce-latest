import { BRAND_COLOR, CSS, LANDING_FAVICON, esc, landingPath, legalPath, wordmark, type PlatformConfig } from "./render-landing.ts";
import { COPY, type LandingLocale } from "./copy.ts";
import { LEGAL, type LegalKind } from "./legal-copy.ts";

const KINDS: LegalKind[] = ["terms", "privacy"];

/** Static legal page (platform Terms or Privacy Policy) in one locale. Draft text, see legal-copy.ts. */
export function renderLegal(locale: LandingLocale, kind: LegalKind, cfg: PlatformConfig): string {
  const l = LEGAL[locale];
  const doc = l.docs[kind];
  const c = COPY[locale];
  const origin = `https://${cfg.domain}`;
  const alt = (loc: LandingLocale) => esc(origin + legalPath(loc, kind));
  const title = esc(`${doc.title} — ${cfg.brand}`);
  const body = doc.sections.map((s) => `<h2>${esc(s.h)}</h2>${s.p.map((p) => `<p>${esc(p)}</p>`).join("")}`).join("\n");
  const other = KINDS.find((k) => k !== kind) as LegalKind;
  return `<!DOCTYPE html>
<html lang="${c.htmlLang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="robots" content="noindex"><meta name="theme-color" content="${BRAND_COLOR}">
<link rel="canonical" href="${alt(locale)}">
<link rel="alternate" hreflang="az" href="${alt("az")}"><link rel="alternate" hreflang="ru" href="${alt("ru")}">
<link rel="icon" type="image/svg+xml" href="${LANDING_FAVICON}"><style>${CSS}.lg{max-width:720px;margin:0 auto;padding:32px 20px 56px}.lg h1{font-size:28px;margin:0 0 8px}.lg h2{font-size:18px;margin:28px 0 6px}.lg p{margin:0 0 10px;color:#334155}.lg .dr{background:#fef3c7;color:#78350f;padding:10px 14px;border-radius:10px;font-size:14px;margin:16px 0}.lg .mt{color:#64748b;font-size:14px}</style></head>
<body><nav class="nav"><div class="w"><a class="logo" href="${esc(landingPath(locale))}">${wordmark(cfg)}</a>
<div class="nr"><a class="nl" href="${esc(legalPath(locale, other))}">${esc(LEGAL[locale].docs[other].title)}</a><a class="nl" hreflang="${locale === "az" ? "ru" : "az"}" href="${esc(legalPath(locale === "az" ? "ru" : "az", kind))}">${esc(c.otherLang)}</a></div></div></nav>
<main class="lg"><h1>${esc(doc.title)}</h1><p class="mt">${esc(l.updated)}</p><div class="dr" role="note">${esc(l.draft)}</div>
${body}
<p><a href="${esc(landingPath(locale))}">${esc(l.back)}</a></p></main>
<footer><div class="w">© ${esc(cfg.brand)}. ${esc(c.footer)}</div></footer></body></html>`;
}
