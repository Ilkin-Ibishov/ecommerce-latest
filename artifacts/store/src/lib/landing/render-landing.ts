import { COPY, type LandingLocale, type LandingCopy } from "./copy.ts";

export interface PlatformPlan {
  id: string;
  /** Kept for the API price check (plan-state.test); the landing never shows it. */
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
  apiBase: string;
  trialDays: number;
  currency: string;
  /** WhatsApp number for price quotes, e.g. +994501234567. Empty: the quote button is left out. */
  contactWhatsapp?: string;
  plans: PlatformPlan[];
  posthogKey?: string;
  posthogHost?: string;
}

export const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Public path of a landing page: az at /landing/, others at /landing/<locale>/. */
export const landingPath = (locale: LandingLocale): string => (locale === "az" ? "/landing/" : `/landing/${locale}/`);

/** Public path of a legal page, next to its landing page: /landing/terms/, /landing/ru/privacy/. */
export const legalPath = (locale: LandingLocale, kind: "terms" | "privacy"): string => `${landingPath(locale)}${kind}/`;

/** Satio brand: primary teal, coin-dot wordmark and favicon (files in landing/img, copied to /landing/img). */
export const BRAND_COLOR = "#0F766E";
export const LANDING_FAVICON = "/landing/img/favicon.svg";
export const wordmark = (cfg: PlatformConfig): string =>
  `<img src="/landing/img/satio-wordmark.svg" alt="${esc(cfg.brand)}" width="78" height="30">`;

export const CSS = `*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#14201E;background:#fff;-webkit-text-size-adjust:100%}
[hidden]{display:none!important}
a{color:inherit}.w{max-width:1080px;margin:0 auto;padding:0 20px}
.nav{position:sticky;top:0;z-index:10;background:rgba(255,255,255,.92);backdrop-filter:blur(10px);border-bottom:1px solid #e2e8f0}
.nav .w{display:flex;align-items:center;justify-content:space-between;min-height:60px;gap:6px;padding:0 12px}
.logo{display:flex;align-items:center;min-height:44px;text-decoration:none;flex-shrink:0}.logo img{display:block;height:24px;width:auto}
.nr{display:flex;align-items:center;gap:2px}.nl{font-size:13px;white-space:nowrap;font-weight:600;text-decoration:none;padding:10px 6px;min-height:44px;display:inline-flex;align-items:center;color:#475569}
.btn{display:inline-flex;align-items:center;justify-content:center;background:#0F766E;color:#fff;padding:14px 26px;border-radius:12px;text-decoration:none;font-weight:700;min-height:48px;box-shadow:0 8px 24px -8px rgba(15,118,110,.6);transition:transform .15s}
.btn:active{transform:scale(.98)}.btn.sm{padding:8px 10px;min-height:44px;font-size:13px;box-shadow:none;white-space:nowrap}.btn:disabled{opacity:.7;cursor:progress}.btn.ld::after{content:"";width:14px;height:14px;margin-left:8px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:sp .7s linear infinite}@keyframes sp{to{transform:rotate(360deg)}}.btn[aria-disabled=true]{background:#475569;box-shadow:none}
.btn.wh{background:#fff;color:#0F766E;box-shadow:none}.btn.wh[aria-disabled=true]{background:#e2e8f0;color:#475569}
.hero{background:radial-gradient(120% 80% at 80% 0%,#0F766E 0%,#0B3B37 55%,#14201E 100%);color:#fff;overflow:hidden}
.hero .w{display:grid;gap:36px;padding-top:40px;padding-bottom:56px}
.badge{display:inline-block;font-size:13px;font-weight:600;padding:6px 12px;border-radius:99px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.2);margin-bottom:16px}
h1{font-size:clamp(30px,8vw,52px);line-height:1.1;margin:0 0 16px;letter-spacing:-.03em;font-weight:800}
.hero p{font-size:17px;color:#D7EFEC;margin:0 0 28px;max-width:46ch}
.su{max-width:420px;margin:20px auto 0;text-align:left;display:grid;gap:12px}.su label{display:grid;gap:4px;font-size:14px;font-weight:600}.su input{font:inherit;font-size:16px;padding:12px;border-radius:10px;border:1px solid #9FD3CC;width:100%;box-sizing:border-box}.su input[aria-invalid="true"]{border-color:#f87171;box-shadow:0 0 0 3px rgba(254,202,202,.4);background:#fff5f5;color:#14201E}.sl{display:flex;align-items:center;gap:6px}.sl em{font-style:normal;font-weight:500;font-size:13px;white-space:nowrap;opacity:.85}.su .er{color:#fff;background:#7f1d1d;border:1px solid rgba(254,202,202,.45);padding:8px 12px;border-radius:10px;font-weight:600}.su .ck{display:flex;align-items:flex-start;gap:10px;font-weight:500;line-height:1.4}.su .ck input{width:22px;height:22px;flex:none;margin:2px 0 0}.su .ck input[aria-invalid="true"]{outline:2px solid #fca5a5;outline-offset:2px}.su .ck a{color:#fff;text-decoration:underline}.su .ok{font-weight:700}.su p{margin:0}.su button{min-height:48px;border:0;cursor:pointer}.ph{display:flex;justify-content:center;align-items:flex-start;padding:8px 0 0}
.fr{width:min(188px,46vw);background:#0b1020;border-radius:26px;padding:7px;box-shadow:0 30px 60px -20px rgba(0,0,0,.65),0 0 0 2px #334155}
.fr img{display:block;width:100%;height:auto;border-radius:20px;background:#1e293b}
.fr.a{transform:rotate(-4deg);z-index:2}.fr.b{margin-left:-6%;margin-top:28px;transform:rotate(4deg)}
section{padding:56px 0}.alt{background:#F7F5F0}h2{font-size:clamp(24px,6vw,36px);line-height:1.2;margin:0 0 28px;letter-spacing:-.02em}
.g{display:grid;gap:14px}.c{background:#fff;border:1px solid #e2e8f0;border-radius:18px;padding:22px}
.c h3{margin:0 0 6px;font-size:18px}.c p{margin:0;color:#475569}.ic{width:44px;height:44px;border-radius:12px;background:#E6F2F0;color:#0F766E;display:grid;place-items:center;margin-bottom:14px;}
.st{counter-reset:s}.st .c{position:relative;padding-left:70px}.st .c:before{counter-increment:s;content:counter(s);position:absolute;left:20px;top:20px;width:36px;height:36px;border-radius:50%;background:#0F766E;color:#fff;display:grid;place-items:center;font-weight:800}
.pl{position:relative}.pl.f{border:2px solid #0F766E;box-shadow:0 20px 40px -20px rgba(15,118,110,.45)}.tag{position:absolute;top:-13px;left:20px;background:#F2A20C;color:#14201E;font-size:12px;font-weight:700;padding:4px 12px;border-radius:99px}
.pl{display:flex;flex-direction:column}.pf{margin:2px 0 0}.pa{display:grid;gap:8px;margin-top:auto;padding-top:18px}.btn.ol{background:#fff;color:#0F766E;border:1.5px solid #0F766E;box-shadow:none}.pn{margin:-16px 0 18px;color:#475569;max-width:60ch}
.pl ul{list-style:none;padding:0;margin:14px 0 0}.pl li{padding:6px 0 6px 26px;position:relative;color:#334155}.pl li:before{content:"";position:absolute;left:0;top:13px;width:14px;height:14px;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2316a34a' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12.5l4.5 4.5L19 7.5'/%3E%3C/svg%3E") no-repeat center/contain}
.trial{display:inline-block;background:#dcfce7;color:#166534;font-weight:700;font-size:14px;padding:6px 14px;border-radius:99px;margin:0 0 28px}
details{background:#fff;border:1px solid #e2e8f0;border-radius:14px;margin-bottom:10px}summary{cursor:pointer;font-weight:700;padding:16px 18px;min-height:52px;list-style:none;display:flex;justify-content:space-between;gap:12px}
summary::-webkit-details-marker{display:none}summary:after{content:"+";color:#0F766E;font-size:22px;line-height:1}details[open] summary:after{content:"\\2212"}details p{margin:0;padding:0 18px 16px;color:#475569}
.cta{background:linear-gradient(135deg,#0F766E,#0B4F4A);color:#fff;text-align:center;border-radius:24px;padding:44px 22px}.cta h2{margin-bottom:12px}.cta p{color:#D7EFEC;margin:0 auto 24px;max-width:44ch}
footer{padding:28px 0 36px;color:#64748b;font-size:14px;text-align:center}
@media(min-width:520px){.nav .w{padding:0 14px;gap:8px}.logo img{height:30px}.nr{gap:0}.nl{font-size:14px;padding:12px 8px}.btn.sm{padding:8px 16px;font-size:14px}}
@media(min-width:760px){.hero .w{grid-template-columns:1.1fr .9fr;align-items:center;padding-top:72px;padding-bottom:88px}.g{grid-template-columns:repeat(3,1fr)}.nl{padding:12px 16px}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}.btn{transition:none}.btn.ld::after{animation-duration:2s}}`;

const svg = (d: string): string =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = [
  svg('<path d="M3 9l1.6-5h14.8L21 9"/><path d="M3 9a3 3 0 006 0 3 3 0 006 0 3 3 0 006 0"/><path d="M5 12v8h14v-8"/><path d="M10 20v-4h4v4"/>'),
  svg('<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>'),
  svg('<path d="M20.5 12a8.5 8.5 0 01-12.4 7.5L3.5 20.5l1.1-4.3A8.5 8.5 0 1120.5 12z"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01"/>'),
  svg('<path d="M3 6.5h11v10H3zM14 9.5h4l3 3.2v3.8h-7"/><circle cx="7" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>'),
  svg('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>'),
  svg('<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>'),
];


const SIGNUP_JS = `(function(){var F=document.getElementById("su"),C=JSON.parse(F.dataset.cfg),M=C.m,B=document.getElementById("sb"),S=document.getElementById("sm"),W=document.getElementById("cw"),R=document.getElementById("rs"),sent=false,busy=false,tm=0,badEl=null;
var N=F.elements.name,L=F.elements.slug,P=F.elements.phone,K=F.elements.code,T=F.elements.terms;
[N,L,P,K,T].forEach(function(el){el.setAttribute("aria-invalid","false")});
function say(t,bad){S.textContent=t;S.className=bad?"er":""}
function clr(el){var t=el||badEl;if(t){t.setAttribute("aria-invalid","false");t.removeAttribute("aria-describedby")}if(!el||badEl===el){badEl=null;if(S.className==="er")say("")}}
function bad(el,msg){if(badEl&&badEl!==el){badEl.setAttribute("aria-invalid","false");badEl.removeAttribute("aria-describedby")}badEl=el;if(el){el.setAttribute("aria-invalid","true");el.setAttribute("aria-describedby","sm");el.focus()}say(msg,1)}
var AZ={"ə":"e","ş":"s","ç":"c","ğ":"g","ö":"o","ü":"u","ı":"i"};
function lat(v){return v.replace(/İ/g,"i").toLowerCase().replace(/[əşçğöüı]/g,function(c){return AZ[c]}).normalize("NFKD").replace(/[\\u0300-\\u036f]/g,"")}
N.addEventListener("input",function(){clr(N);if(!L.dataset.t){L.value=lat(N.value).replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,30).replace(/-+$/,"");clr(L)}});
L.addEventListener("input",function(){L.dataset.t=1;L.value=lat(L.value).replace(/[^a-z0-9-]/g,"");clr(L)});
P.addEventListener("input",function(){clr(P)});
K.addEventListener("input",function(){clr(K)});
T.addEventListener("change",function(){clr(T)});
function ld(b,on){b.classList.toggle("ld",on);b.setAttribute("aria-busy",on?"true":"false")}
function post(u,b){return fetch(C.api+u,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b)}).then(function(r){return r.json().catch(function(){return{}}).then(function(j){return{s:r.status,j:j}})})}
function fail(r){var j=r.j||{};if(r.s===429)return say(M.wait,1);if(j.reason==="reserved"||j.reason==="taken"||j.reason==="invalid")return bad(L,M[j.reason]);if(j.reason==="phone_used")return bad(P,M.phone_used);if(j.reason==="terms_required")return bad(T,M.terms_required);if(j.reason==="invalid_code"||j.reason==="not_found_or_expired"||j.reason==="max_attempts")return bad(K,M.badCode);if(j.reason&&M[j.reason])return say(M[j.reason],1);say(M.error,1)}
function cool(n){clearInterval(tm);R.disabled=true;var t=n;R.textContent=M.resend+" ("+t+")";tm=setInterval(function(){t--;if(t<=0){clearInterval(tm);R.disabled=false;R.textContent=M.resend}else R.textContent=M.resend+" ("+t+")"},1000)}
R.addEventListener("click",function(){if(busy||R.disabled)return;var phone=P.value.replace(/\\s/g,"");if(!phone||phone==="+994")return bad(P,M.phoneRequired);if(!/^\\+994\\d{9}$/.test(phone))return bad(P,M.badPhone);busy=true;R.disabled=true;ld(R,1);clr();say("");post("/public/signup/otp",{phone:phone}).then(function(r){if(r.s>=400){R.disabled=false;return fail(r)}say(M.codeSent);cool(30)}).catch(function(){R.disabled=false;say(M.error,1)}).then(function(){busy=false;ld(R,0)})});
F.addEventListener("submit",function(e){e.preventDefault();if(busy)return;var name=N.value.trim(),slug=L.value,phone=P.value.replace(/\\s/g,"");
if(!name)return bad(N,M.nameRequired);
if(name.length<2)return bad(N,M.nameShort);
if(!slug)return bad(L,M.slugRequired);
if(!/^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(slug)||slug.indexOf("--")!==-1)return bad(L,M.invalid);
if(!phone||phone==="+994")return bad(P,M.phoneRequired);
if(!/^\\+994\\d{9}$/.test(phone))return bad(P,M.badPhone);
if(sent){var code=K.value.trim();if(!code)return bad(K,M.codeRequired);if(!/^\\d{6}$/.test(code))return bad(K,M.badCode)}
if(!T.checked)return bad(T,M.terms_required);
busy=true;B.disabled=true;ld(B,1);clr();say("");
var p=sent?post("/public/signup",{name:N.value,slug:slug,phone:phone,code:K.value.trim(),accepted_terms:true}):fetch(C.api+"/public/signup/slug-check?slug="+slug).then(function(r){return r.json().catch(function(){return{}}).then(function(j){return{s:r.status,j:j}})}).then(function(r){if(r.s>=400)return r;if(!r.j.available)return{s:409,j:{reason:r.j.reason}};return post("/public/signup/otp",{phone:phone})});
function phCapture(ev,props){if(window.posthog&&typeof window.posthog.capture==="function"){window.posthog.capture(ev,props||{})}}
p.then(function(r){if(r.s>=400)return fail(r);if(!sent){sent=true;W.hidden=false;R.hidden=false;cool(30);K.focus();B.textContent=M.create;say(M.codeSent);phCapture("landing_signup_otp_requested",{locale:C.loc})}else{clearInterval(tm);phCapture("landing_signup_completed",{status:r.j&&r.j.status||"provisioning",locale:C.loc});F.innerHTML="";var d=document.createElement("p");d.className="ok";var n=document.createElement("p");var h=slug+"."+C.domain;if(r.j&&r.j.status==="active"){d.textContent=M.okActive;var a=document.createElement("a");a.href="https://"+h+"/admin";a.textContent=h+"/admin";n.textContent=M.okActiveNote+" ";n.append(a)}else{d.textContent=M.ok+" "+h;n.textContent=M.okNote}F.append(d,n)}}).catch(function(){say(M.error,1)}).then(function(){busy=false;B.disabled=false;ld(B,0)})})})();`;


function signupForm(c: LandingCopy, cfg: PlatformConfig, locale: LandingLocale): string {
  const f = c.form;
  const data = esc(JSON.stringify({ api: cfg.apiBase, domain: cfg.domain, loc: locale, m: f }));
  return `<form id="su" class="su" data-cfg="${data}" novalidate>
<label>${esc(f.name)}<input name="name" autocomplete="organization" maxlength="80" required></label>
<label>${esc(f.slug)}<span class="sl"><input name="slug" autocapitalize="none" autocomplete="off" maxlength="30" required><em>.${esc(cfg.domain)}</em></span></label>
<label>${esc(f.phone)}<input name="phone" type="tel" inputmode="tel" autocomplete="tel" value="+994" required></label>
<label id="cw" hidden>${esc(f.code)}<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6"></label>
<label class="ck"><input name="terms" type="checkbox" required><span>${esc(f.consentA)} <a href="${esc(legalPath(locale, "terms"))}" target="_blank" rel="noopener">${esc(f.termsLink)}</a> ${esc(f.consentAnd)} <a href="${esc(legalPath(locale, "privacy"))}" target="_blank" rel="noopener">${esc(f.privacyLink)}</a>${esc(f.consentB)}</span></label>
<p id="sm" role="status" aria-live="polite"></p>
<button class="btn wh sm" type="button" id="rs" hidden>${esc(f.resend)}</button>
<button class="btn wh" type="submit" id="sb">${esc(f.sendCode)}</button></form>
<script>${SIGNUP_JS}</script>`;
}

function posthogSnippet(cfg: PlatformConfig, locale: LandingLocale): string {
  const key = cfg.posthogKey?.trim();
  if (!key) return "";
  const rawHost = (cfg.posthogHost ?? "").trim().replace(/\/+$/, "");
  const host = !rawHost || rawHost.toLowerCase() === "https://eu.i.posthog.com" ? "/ingest" : rawHost;
  const assetsHost = host.includes("eu.i.posthog.com") ? "https://eu-assets.i.posthog.com" : host;
  const initCfg = JSON.stringify({
    api_host: host,
    ui_host: "https://eu.posthog.com",
    capture_exceptions: false,
    person_profiles: "identified_only",
    session_recording: { maskAllInputs: true, recordCrossOriginIframes: false },
  }).replace(/</g, "\\u003c");
  const safeKey = JSON.stringify(key).replace(/</g, "\\u003c");
  const safeAssets = JSON.stringify(`${assetsHost}/static/array.js`).replace(/</g, "\\u003c");
  const safeLoc = JSON.stringify(locale);
  return `<script>!function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.async=!0,p.src=${safeAssets},(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="init capture register register_once unregister identify reset".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);posthog.init(${safeKey},${initCfg});posthog.register({surface:"landing",locale:${safeLoc}});document.addEventListener("click",function(ev){var a=ev.target&&ev.target.closest&&ev.target.closest("a[data-ph-ev]");if(!a)return;posthog.capture(a.dataset.phEv,{location:a.dataset.phLoc||undefined,plan_id:a.dataset.phPlan||undefined,action:a.dataset.phAct||undefined,locale:${safeLoc}})});</script>`;
}

export function renderLanding(locale: LandingLocale, cfg: PlatformConfig): string {
  const c = COPY[locale];
  const other: LandingLocale = locale === "az" ? "ru" : "az";
  const origin = `https://${cfg.domain}`;
  const url = (l: LandingLocale) => esc(origin + landingPath(l));
  const label = cfg.signupOpen ? c.cta : c.ctaClosed;
  const btn = (cls = "", loc = "hero") => {
    const text = cls === "sm" ? (cfg.signupOpen ? c.navCta : c.navCtaClosed) : label;
    return cfg.signupOpen
      ? `<a class="btn ${cls}" data-ph-ev="landing_cta_clicked" data-ph-loc="${loc}" href="${esc(cfg.signupPath)}">${esc(text)}</a>`
      : `<a class="btn ${cls}" aria-disabled="true" href="#start">${esc(text)}</a>`;
  };
  const title = esc(c.title(cfg.brand));
  // Plans show no price (owner 2026-12-21, like kassaprogrami.az): a trial button and, when a number is set, a WhatsApp quote button.
  const wa = (cfg.contactWhatsapp ?? "").replace(/\D/g, "");
  const planActions = (planId: string, name: string): string => {
    const tryBtn = cfg.signupOpen ? `<a class="btn sm" data-ph-ev="landing_plan_clicked" data-ph-plan="${esc(planId)}" data-ph-act="trial" href="${esc(cfg.signupPath)}">${esc(c.planTry)}</a>` : "";
    const quoteBtn = wa
      ? `<a class="btn sm ol" data-ph-ev="landing_plan_clicked" data-ph-plan="${esc(planId)}" data-ph-act="quote" href="${esc(`https://wa.me/${wa}?text=${encodeURIComponent(c.quoteMessage(cfg.brand, name))}`)}" target="_blank" rel="noopener">${esc(c.planQuote)}</a>`
      : "";
    return tryBtn || quoteBtn ? `<div class="pa">${tryBtn}${quoteBtn}</div>` : "";
  };
  const plans = cfg.plans
    .map((p) => {
      const name = c.planNames[p.id] ?? p.id;
      return `<div class="c pl${p.featured ? " f" : ""}">${p.featured ? `<span class="tag">${esc(c.popular)}</span>` : ""}<h3>${esc(name)}</h3>
<p class="pf">${esc(c.planFor[p.id] ?? "")}</p>
<ul>${c.limits(p).map((l) => `<li>${esc(l)}</li>`).join("")}<li>${esc(c.noCommission)}</li></ul>${planActions(p.id, name)}</div>`;
    })
    .join("\n");
  const phone = `<div><div class="ph"><div class="fr a"><img src="/landing/img/counter-${locale}.jpg" width="750" height="1624" decoding="sync" fetchpriority="high" alt="${esc(c.mock.order)}"></div><div class="fr b"><img src="/landing/img/dashboard-${locale}.jpg" width="750" height="1624" decoding="sync" fetchpriority="high" alt="${esc(c.mock.shop)}"></div></div></div>`;
  return `<!DOCTYPE html>
<html lang="${c.htmlLang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="${esc(c.description)}"><meta name="theme-color" content="${BRAND_COLOR}">
<link rel="canonical" href="${url(locale)}">
<link rel="alternate" hreflang="az" href="${url("az")}"><link rel="alternate" hreflang="ru" href="${url("ru")}"><link rel="alternate" hreflang="x-default" href="${url("az")}">
<meta property="og:title" content="${title}"><meta property="og:description" content="${esc(c.description)}"><meta property="og:type" content="website"><meta property="og:url" content="${url(locale)}">
<link rel="icon" type="image/svg+xml" href="${LANDING_FAVICON}"><style>${CSS}</style>${posthogSnippet(cfg, locale)}</head>
<body><nav class="nav"><div class="w"><a class="logo" href="${esc(landingPath(locale))}">${wordmark(cfg)}</a>
<div class="nr"><a class="nl np" href="#pricing">${esc(c.navPricing)}</a><a class="nl" hreflang="${other}" href="${esc(landingPath(other))}">${esc(c.otherLang)}</a>${btn("sm", "nav")}</div></div></nav>
<main><div class="hero"><div class="w"><div><span class="badge">${esc(c.badge)}</span><h1>${esc(c.tagline)}</h1><p>${esc(c.description)}</p>${btn("wh", "hero")}</div>${phone}</div></div>
<section><div class="w"><h2>${esc(c.featuresTitle)}</h2><div class="g">${c.features(cfg.domain).map((f, i) => `<div class="c"><div class="ic">${ICONS[i % ICONS.length]}</div><h3>${esc(f.title)}</h3><p>${esc(f.text)}</p></div>`).join("")}</div></div></section>
<section class="alt"><div class="w"><h2>${esc(c.stepsTitle)}</h2><div class="g st">${c.steps(cfg.domain).map((s) => `<div class="c"><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></div>`).join("")}</div></div></section>
<section id="pricing"><div class="w"><h2>${esc(c.pricingTitle)}</h2><p class="pn">${esc(c.priceNote)}</p><span class="trial">${esc(c.trial(cfg.trialDays))}</span><div class="g">${plans}</div></div></section>
<section class="alt"><div class="w"><h2>${esc(c.faqTitle)}</h2>${c.faq.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join("")}</div></section>
<section id="start"><div class="w"><div class="cta"><h2>${esc(c.closing)}</h2><p>${esc(cfg.signupOpen ? c.startOpen : c.startClosed)}</p>${cfg.signupOpen ? signupForm(c, cfg, locale) : btn("wh")}</div></div></section></main>
<footer><div class="w">© ${esc(cfg.brand)}. ${esc(c.footer)} <a href="${esc(legalPath(locale, "terms"))}">${esc(c.footerTerms)}</a> · <a href="${esc(legalPath(locale, "privacy"))}">${esc(c.footerPrivacy)}</a></div></footer></body></html>`;
}

export function renderSitemap(cfg: PlatformConfig): string {
  const paths = (["az", "ru"] as const).flatMap((l) => [landingPath(l), legalPath(l, "terms"), legalPath(l, "privacy")]);
  const urls = paths.map((p) => `<url><loc>${esc(`https://${cfg.domain}${p}`)}</loc></url>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`;
}
