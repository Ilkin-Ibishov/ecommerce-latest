import { COPY, type LandingLocale } from "./copy.ts";

export interface PlatformPlan {
  id: string;
  price: number;
  points: number;
  products: number;
  staff: number;
  featured?: boolean;
}

export interface PlatformConfig {
  brand: string;
  domain: string;
  signupPath: string;
  signupOpen: boolean;
  trialDays: number;
  currency: string;
  plans: PlatformPlan[];
}

const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Public path of a landing page: az at /landing/, others at /landing/<locale>/. */
export const landingPath = (locale: LandingLocale): string => (locale === "az" ? "/landing/" : `/landing/${locale}/`);

const CSS = `*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#0f172a;background:#fff;-webkit-text-size-adjust:100%}
a{color:inherit}.w{max-width:1080px;margin:0 auto;padding:0 20px}
.nav{position:sticky;top:0;z-index:10;background:rgba(255,255,255,.92);backdrop-filter:blur(10px);border-bottom:1px solid #e2e8f0}
.nav .w{display:flex;align-items:center;justify-content:space-between;min-height:60px;gap:8px}
.logo{display:flex;align-items:center;gap:10px;font-weight:800;font-size:19px;text-decoration:none;letter-spacing:-.02em}
.logo i{width:30px;height:30px;border-radius:9px;background:linear-gradient(135deg,#6366f1,#8b5cf6);display:grid;place-items:center;color:#fff;font-style:normal;font-size:16px}
.nav .w{padding:0 14px}.nr{display:flex;align-items:center;gap:0}.nl{font-size:14px;white-space:nowrap;font-weight:600;text-decoration:none;padding:12px 8px;min-height:44px;display:inline-flex;align-items:center;color:#475569}
.btn{display:inline-flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#6366f1,#7c3aed);color:#fff;padding:14px 26px;border-radius:12px;text-decoration:none;font-weight:700;min-height:48px;box-shadow:0 8px 24px -8px rgba(99,102,241,.7);transition:transform .15s}
.btn:active{transform:scale(.98)}.btn.sm{padding:8px 12px;min-height:44px;font-size:13px;box-shadow:none;white-space:nowrap}.np{display:none}.btn[aria-disabled=true]{background:#475569;box-shadow:none}
.btn.wh{background:#fff;color:#4338ca;box-shadow:none}.btn.wh[aria-disabled=true]{background:#e2e8f0;color:#475569}
.hero{background:radial-gradient(120% 80% at 80% 0%,#4338ca 0%,#1e1b4b 55%,#0f172a 100%);color:#fff;overflow:hidden}
.hero .w{display:grid;gap:36px;padding-top:40px;padding-bottom:56px}
.badge{display:inline-block;font-size:13px;font-weight:600;padding:6px 12px;border-radius:99px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.2);margin-bottom:16px}
h1{font-size:clamp(30px,8vw,52px);line-height:1.1;margin:0 0 16px;letter-spacing:-.03em;font-weight:800}
.hero p{font-size:17px;color:#c7d2fe;margin:0 0 28px;max-width:46ch}
.phone{justify-self:center;width:min(260px,72vw);background:#0b1020;border-radius:34px;padding:10px;box-shadow:0 30px 60px -20px rgba(0,0,0,.6),0 0 0 2px #334155}
.scr{background:#f8fafc;border-radius:26px;padding:14px;color:#0f172a;min-height:330px}
.sh{font-weight:800;font-size:15px;margin-bottom:12px;display:flex;align-items:center;gap:6px}.sh:before{content:"";width:8px;height:8px;border-radius:50%;background:#22c55e}
.gr{display:grid;grid-template-columns:1fr 1fr;gap:10px}.pc{background:#fff;border-radius:14px;padding:8px;box-shadow:0 1px 3px rgba(15,23,42,.08);font-size:12px;font-weight:600}
.pc b{display:block;height:64px;border-radius:10px;margin-bottom:6px}.pc small{display:block;color:#6366f1;font-weight:700;margin-top:2px}
.toast{margin-top:12px;background:#4f46e5;color:#fff;border-radius:12px;padding:10px 12px;font-size:12px;font-weight:600}
section{padding:56px 0}.alt{background:#f8fafc}h2{font-size:clamp(24px,6vw,36px);line-height:1.2;margin:0 0 28px;letter-spacing:-.02em}
.g{display:grid;gap:14px}.c{background:#fff;border:1px solid #e2e8f0;border-radius:18px;padding:22px}
.c h3{margin:0 0 6px;font-size:18px}.c p{margin:0;color:#475569}.ic{width:44px;height:44px;border-radius:12px;background:#eef2ff;color:#4f46e5;display:grid;place-items:center;margin-bottom:14px;font-size:22px}
.st{counter-reset:s}.st .c{position:relative;padding-left:70px}.st .c:before{counter-increment:s;content:counter(s);position:absolute;left:20px;top:20px;width:36px;height:36px;border-radius:50%;background:#4f46e5;color:#fff;display:grid;place-items:center;font-weight:800}
.pl{position:relative}.pl.f{border:2px solid #6366f1;box-shadow:0 20px 40px -20px rgba(99,102,241,.5)}.tag{position:absolute;top:-13px;left:20px;background:#6366f1;color:#fff;font-size:12px;font-weight:700;padding:4px 12px;border-radius:99px}
.p{font-size:38px;font-weight:800;letter-spacing:-.03em;margin:8px 0}.p small{font-size:15px;font-weight:500;color:#64748b}
.pl ul{list-style:none;padding:0;margin:14px 0 0}.pl li{padding:6px 0 6px 26px;position:relative;color:#334155}.pl li:before{content:"\\2713";position:absolute;left:0;color:#16a34a;font-weight:800}
.trial{display:inline-block;background:#dcfce7;color:#166534;font-weight:700;font-size:14px;padding:6px 14px;border-radius:99px;margin:0 0 28px}
details{background:#fff;border:1px solid #e2e8f0;border-radius:14px;margin-bottom:10px}summary{cursor:pointer;font-weight:700;padding:16px 18px;min-height:52px;list-style:none;display:flex;justify-content:space-between;gap:12px}
summary::-webkit-details-marker{display:none}summary:after{content:"+";color:#6366f1;font-size:22px;line-height:1}details[open] summary:after{content:"\\2212"}details p{margin:0;padding:0 18px 16px;color:#475569}
.cta{background:linear-gradient(135deg,#4338ca,#7c3aed);color:#fff;text-align:center;border-radius:24px;padding:44px 22px}.cta h2{margin-bottom:12px}.cta p{color:#e0e7ff;margin:0 auto 24px;max-width:44ch}
footer{padding:28px 0 36px;color:#64748b;font-size:14px;text-align:center}
@media(min-width:520px){.np{display:inline-flex}.btn.sm{padding:8px 16px;font-size:14px}}
@media(min-width:760px){.hero .w{grid-template-columns:1.1fr .9fr;align-items:center;padding-top:72px;padding-bottom:88px}.g{grid-template-columns:repeat(3,1fr)}.nl{padding:12px 16px}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}.btn{transition:none}}`;

const ICONS = ["\u{1F6D2}", "\u{1F4E6}", "\u{1F4AC}", "\u{1F69A}", "\u{1F310}", "\u{1F4F1}"];
const TINTS = ["#fde68a", "#bbf7d0", "#bfdbfe", "#fbcfe8"];

export function renderLanding(locale: LandingLocale, cfg: PlatformConfig): string {
  const c = COPY[locale];
  const other: LandingLocale = locale === "az" ? "ru" : "az";
  const origin = `https://${cfg.domain}`;
  const url = (l: LandingLocale) => esc(origin + landingPath(l));
  const label = cfg.signupOpen ? c.cta : c.ctaClosed;
  const btn = (cls = "") => {
    const text = cls === "sm" ? (cfg.signupOpen ? c.navCta : c.navCtaClosed) : label;
    return cfg.signupOpen
      ? `<a class="btn ${cls}" href="${esc(cfg.signupPath)}">${esc(text)}</a>`
      : `<a class="btn ${cls}" aria-disabled="true" href="#start">${esc(text)}</a>`;
  };
  const title = esc(c.title(cfg.brand));
  const plans = cfg.plans
    .map(
      (p) => `<div class="c pl${p.featured ? " f" : ""}">${p.featured ? `<span class="tag">${esc(c.popular)}</span>` : ""}<h3>${esc(c.planNames[p.id] ?? p.id)}</h3>
<div class="p">${p.price} ${esc(cfg.currency)} <small>/ ${esc(c.perMonth)}</small></div>
<ul>${c.limits(p).map((l) => `<li>${esc(l)}</li>`).join("")}</ul></div>`,
    )
    .join("\n");
  const phone = `<div class="phone" aria-hidden="true"><div class="scr"><div class="sh">${esc(c.mock.shop)}</div><div class="gr">${c.mock.items
    .map((n, i) => `<div class="pc"><b style="background:${TINTS[i % TINTS.length]}"></b>${esc(n)}<small>${(i + 2) * 19} ${esc(cfg.currency)}</small></div>`)
    .join("")}</div><div class="toast">✓ ${esc(c.mock.order)} · WhatsApp</div></div></div>`;
  return `<!DOCTYPE html>
<html lang="${c.htmlLang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="${esc(c.description)}"><meta name="theme-color" content="#1e1b4b">
<link rel="canonical" href="${url(locale)}">
<link rel="alternate" hreflang="az" href="${url("az")}"><link rel="alternate" hreflang="ru" href="${url("ru")}"><link rel="alternate" hreflang="x-default" href="${url("az")}">
<meta property="og:title" content="${title}"><meta property="og:description" content="${esc(c.description)}"><meta property="og:type" content="website"><meta property="og:url" content="${url(locale)}">
<link rel="icon" type="image/svg+xml" href="/favicon.svg"><style>${CSS}</style></head>
<body><nav class="nav"><div class="w"><a class="logo" href="${esc(landingPath(locale))}"><i>◆</i>${esc(cfg.brand)}</a>
<div class="nr"><a class="nl np" href="#pricing">${esc(c.navPricing)}</a><a class="nl" hreflang="${other}" href="${esc(landingPath(other))}">${esc(c.otherLang)}</a>${btn("sm")}</div></div></nav>
<main><div class="hero"><div class="w"><div><span class="badge">${esc(c.badge)}</span><h1>${esc(c.tagline)}</h1><p>${esc(c.description)}</p>${btn("wh")}</div>${phone}</div></div>
<section><div class="w"><h2>${esc(c.featuresTitle)}</h2><div class="g">${c.features.map((f, i) => `<div class="c"><div class="ic" aria-hidden="true">${ICONS[i % ICONS.length]}</div><h3>${esc(f.title)}</h3><p>${esc(f.text)}</p></div>`).join("")}</div></div></section>
<section class="alt"><div class="w"><h2>${esc(c.stepsTitle)}</h2><div class="g st">${c.steps.map((s) => `<div class="c"><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></div>`).join("")}</div></div></section>
<section id="pricing"><div class="w"><h2>${esc(c.pricingTitle)}</h2><span class="trial">${esc(c.trial(cfg.trialDays))}</span><div class="g">${plans}</div></div></section>
<section class="alt"><div class="w"><h2>${esc(c.faqTitle)}</h2>${c.faq.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join("")}</div></section>
<section id="start"><div class="w"><div class="cta"><h2>${esc(c.closing)}</h2><p>${esc(cfg.signupOpen ? c.startOpen : c.startClosed)}</p>${btn("wh")}</div></div></section></main>
<footer><div class="w">© ${esc(cfg.brand)}. ${esc(c.footer)}</div></footer></body></html>`;
}

export function renderSitemap(cfg: PlatformConfig): string {
  const urls = (["az", "ru"] as const)
    .map((l) => `<url><loc>${esc(`https://${cfg.domain}${landingPath(l)}`)}</loc></url>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`;
}
