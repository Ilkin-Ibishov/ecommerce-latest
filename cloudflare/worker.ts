/**
 * Edge router for Satio storefront & landing on Cloudflare Workers Static Assets.
 * Invoked for `/`, `/az`, `/az/*`, `/ru`, `/ru/*`, `/en`, `/en/*`, `/admin`, `/admin/*`, `/ingest/*`,
 * `/robots.txt`, `/sitemap.xml`, `/manifest.json`, `/pwa-icon.svg`, `/pwa-icon-*.png`,
 * `/apple-touch-icon.png`, `/llms.txt`, and `/.well-known/ard.json` (`run_worker_first`).
 */

import { isPostHogIngestPath, proxyPostHogIngest } from "./posthog-proxy";

export interface AssetFetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface WorkerEnv {
  ASSETS: AssetFetcher;
  /** Primary platform apex domain (e.g. "satio.website" or "test.satio.website"). */
  PLATFORM_DOMAIN?: string;
  /** Comma-separated legacy platform domains treated as platform apex. */
  LEGACY_PLATFORM_DOMAINS?: string;
  /** Upstream API origin for per-store SEO (`/api/public/seo/*`). */
  API_ORIGIN?: string;
  /**
   * Service binding to the API Worker (docs/design-notes/api-on-workers.md). When set, `/api/*` on this host and
   * the Worker's own API reads go to it instead of API_ORIGIN. Only fetch() on the default entrypoint: placement
   * (next to Supabase) does not apply to RPC.
   */
  API?: AssetFetcher;
}

const DEFAULT_PLATFORM_DOMAIN = "satio.website";
const DEFAULT_LEGACY_DOMAINS = "";
const DEFAULT_API_ORIGIN = "https://api-production-df0115cb.up.railway.app";
const STORE_HOME_PATHS = new Set(["/", "/az", "/ru", "/en"]);
const STORE_HTML_PREFIXES = ["/az", "/ru", "/en", "/admin"];
const BOOTSTRAP_TIMEOUT_MS = 800;
const BOOTSTRAP_REFRESH_TIMEOUT_MS = 5_000;
const BOOTSTRAP_FRESH_MS = 15_000;
const BOOTSTRAP_CACHE_MAX_AGE_SECONDS = 600;
const STATIC_ASSET_EXT_RE =
  /\.(?:js|mjs|cjs|css|map|png|jpe?g|webp|avif|gif|svg|ico|woff2?|ttf|eot|json|xml|txt|pdf|webmanifest)$/i;

function isStoreHtmlRoute(pathname: string): boolean {
  if (pathname.startsWith("/assets/")) return false;
  if (STATIC_ASSET_EXT_RE.test(pathname)) return false;
  if (pathname === "/") return true;
  return STORE_HTML_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

interface EdgeCache {
  match(request: RequestInfo | URL): Promise<Response | undefined>;
  put(request: RequestInfo | URL, response: Response): Promise<void>;
}

function getDefaultEdgeCache(): EdgeCache | null {
  if (typeof caches !== "undefined" && "default" in caches) {
    return (caches as unknown as { default?: EdgeCache }).default ?? null;
  }
  return null;
}

interface PwaPngRouteSpec {
  size: 180 | 192 | 512;
  maskable: boolean;
  opaque: boolean;
  fallbackAsset: string;
}

const PWA_PNG_ROUTES: Record<string, PwaPngRouteSpec> = {
  "/pwa-icon-192.png": { size: 192, maskable: false, opaque: false, fallbackAsset: "/icon-192.png" },
  "/pwa-icon-512.png": { size: 512, maskable: false, opaque: false, fallbackAsset: "/icon-512.png" },
  "/pwa-icon-192-maskable.png": { size: 192, maskable: true, opaque: true, fallbackAsset: "/icon-192.png" },
  "/pwa-icon-512-maskable.png": { size: 512, maskable: true, opaque: true, fallbackAsset: "/icon-512.png" },
  "/apple-touch-icon.png": { size: 180, maskable: false, opaque: true, fallbackAsset: "/icon-192.png" },
};

export function isPlatformHost(
  hostname: string,
  env: Pick<WorkerEnv, "PLATFORM_DOMAIN" | "LEGACY_PLATFORM_DOMAINS">,
): boolean {
  const host = hostname.toLowerCase().replace(/:\d+$/, "");
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host.endsWith(".workers.dev") ||
    host.endsWith(".pages.dev")
  ) {
    return true;
  }

  const domains = [
    env.PLATFORM_DOMAIN?.trim() || DEFAULT_PLATFORM_DOMAIN,
    ...(env.LEGACY_PLATFORM_DOMAINS ?? DEFAULT_LEGACY_DOMAINS).split(","),
  ]
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);

  return domains.some((d) => host === d || host === `www.${d}`);
}

async function proxySeo(
  kind: "robots" | "sitemap",
  host: string,
  apiOrigin: string,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const base = apiOrigin.trim().replace(/\/+$/, "");
  const upstream = `${base}/api/public/seo/${kind}?host=${encodeURIComponent(host)}`;
  try {
    const res = await fetchImpl(upstream, {
      headers: { Accept: kind === "sitemap" ? "application/xml, text/xml" : "text/plain" },
    });
    const headers = new Headers(res.headers);
    headers.set("Cache-Control", "public, max-age=300");
    return new Response(res.body, { status: res.status, headers });
  } catch {
    return new Response(kind === "robots" ? "User-agent: *\nAllow: /\n" : "", {
      status: 502,
      headers: { "Content-Type": kind === "sitemap" ? "application/xml" : "text/plain" },
    });
  }
}

function buildLlmsTxt(origin: string, host: string, platform: boolean): string {
  if (platform) {
    return [
      "# Satio",
      "",
      "> Satio — onlayn mağaza, anbar, kassa və sifariş idarəetmə platforması.",
      "",
      "## Links",
      `- [Landing](${origin}/landing/): Platform overview and onboarding`,
      `- [Storefront (AZ)](${origin}/az): Azerbaijani storefront`,
      `- [Storefront (RU)](${origin}/ru): Russian storefront`,
      `- [Storefront (EN)](${origin}/en): English storefront`,
      `- [Sitemap](${origin}/sitemap.xml): XML sitemap`,
      `- [ARD Manifest](${origin}/.well-known/ard.json): Agentic Resource Discovery manifest`,
      "",
    ].join("\n");
  }
  return [
    `# ${host}`,
    "",
    `> Online storefront hosted on Satio (${host}). Browse products, categories, and place orders online.`,
    "",
    "## Storefront",
    `- [Home (AZ)](${origin}/az): Storefront homepage in Azerbaijani`,
    `- [Products](${origin}/az/products): Browse full product catalog`,
    `- [Categories](${origin}/az/categories): Browse product categories`,
    `- [Search](${origin}/az/search): Search products`,
    `- [Sitemap](${origin}/sitemap.xml): Store product and page sitemap`,
    `- [ARD Manifest](${origin}/.well-known/ard.json): Agentic Resource Discovery manifest`,
    "",
  ].join("\n");
}

function buildArdManifest(origin: string, host: string, platform: boolean) {
  const publisher = host.replace(/[^a-z0-9.-]/gi, "").toLowerCase() || "satio.website";
  const entries = platform
    ? [
        {
          identifier: `urn:air:${publisher}:web:platform`,
          displayName: "Satio Platform",
          type: "text/markdown",
          url: `${origin}/llms.txt`,
          description: "Satio e-commerce, inventory, and POS platform overview and storefront links.",
          capabilities: ["StorefrontDiscovery", "MerchantOnboarding"],
          tags: ["ecommerce", "pos", "satio"],
          representativeQueries: [
            "What is Satio e-commerce platform",
            "Create an online store on Satio",
          ],
        },
      ]
    : [
        {
          identifier: `urn:air:${publisher}:web:storefront`,
          displayName: `${host} Storefront`,
          type: "text/markdown",
          url: `${origin}/llms.txt`,
          description: `Public product catalog, categories, and order tracking for ${host}.`,
          capabilities: ["CatalogBrowse", "ProductSearch", "OrderTracking"],
          tags: ["ecommerce", "storefront", "catalog"],
          representativeQueries: [
            `Browse products on ${host}`,
            `Find product categories on ${host}`,
            `Search items in ${host}`,
          ],
        },
      ];

  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    entries,
  };
}

function escapeHtmlAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function buildWsrvUrl(rawUrl: string, width: number): string {
  if (rawUrl.includes("wsrv.nl")) return rawUrl;
  const params = new URLSearchParams();
  params.set("url", rawUrl);
  params.set("w", String(width));
  params.set("output", "webp");
  params.set("q", "80");
  return `https://wsrv.nl/?${params.toString()}`;
}

function buildHeroPreloadTag(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
  } catch {
    return "";
  }
  if (rawUrl.includes("wsrv.nl")) {
    return `<link rel="preload" as="image" fetchpriority="high" href="${escapeHtmlAttr(rawUrl)}" imagesizes="(max-width: 1023px) 100vw, 58vw">`;
  }
  const srcSet = `${buildWsrvUrl(rawUrl, 480)} 480w, ${buildWsrvUrl(rawUrl, 800)} 800w, ${buildWsrvUrl(rawUrl, 1200)} 1200w`;
  return `<link rel="preload" as="image" fetchpriority="high" imagesrcset="${escapeHtmlAttr(srcSet)}" imagesizes="(max-width: 1023px) 100vw, 58vw">`;
}

export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

interface StoreBootstrapPayload {
  id?: string;
  slug?: string;
  status?: string;
  paused?: boolean;
  pause_reason?: string | null;
  primary_origin?: string;
  hero_image_url?: string | null;
}

interface CachedBootstrapEntry {
  payload: StoreBootstrapPayload;
  fetchedAt: number;
}

const inFlightBootstrapRefresh = new Map<string, Promise<void>>();

async function fetchBootstrapFromOrigin(
  upstream: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<{ kind: "ok"; payload: StoreBootstrapPayload } | { kind: "missing" } | { kind: "error" }> {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(upstream, {
      headers: { Accept: "application/json" },
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (res.status === 404) return { kind: "missing" };
    if (!res.ok) return { kind: "error" };
    const data = (await res.json()) as StoreBootstrapPayload;
    if (!(data && typeof data === "object" && data.id)) return { kind: "error" };
    return { kind: "ok", payload: data };
  } catch {
    return { kind: "error" };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function writeBootstrapCache(
  cache: EdgeCache,
  cacheKey: Request,
  payload: StoreBootstrapPayload,
): Promise<void> {
  try {
    const entry: CachedBootstrapEntry = { payload, fetchedAt: Date.now() };
    await cache.put(
      cacheKey,
      new Response(JSON.stringify(entry), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": `public, max-age=${BOOTSTRAP_CACHE_MAX_AGE_SECONDS}`,
        },
      }),
    );
  } catch {
    // Ignore cache write failures so bootstrap still succeeds.
  }
}

function scheduleBootstrapRefresh(
  upstream: string,
  cache: EdgeCache,
  cacheKey: Request,
  fetchImpl: typeof fetch,
  ctx?: ExecutionContextLike,
): void {
  let refresh = inFlightBootstrapRefresh.get(upstream);
  if (!refresh) {
    refresh = fetchBootstrapFromOrigin(upstream, fetchImpl, BOOTSTRAP_REFRESH_TIMEOUT_MS)
      .then(async (result) => {
        if (result.kind === "ok") {
          await writeBootstrapCache(cache, cacheKey, result.payload);
        }
      })
      .catch(() => {
        // Keep stale cache entry if background refresh fails.
      })
      .finally(() => {
        inFlightBootstrapRefresh.delete(upstream);
      });
    inFlightBootstrapRefresh.set(upstream, refresh);
  }
  ctx?.waitUntil(refresh);
}

async function fetchStoreBootstrap(
  host: string,
  apiOrigin: string,
  fetchImpl: typeof fetch,
  ctx?: ExecutionContextLike,
): Promise<StoreBootstrapPayload | "missing" | null> {
  const base = apiOrigin.trim().replace(/\/+$/, "");
  const upstream = `${base}/api/public/store-by-host?host=${encodeURIComponent(host)}`;
  const cache = getDefaultEdgeCache();
  const cacheKey = cache ? new Request(upstream, { method: "GET" }) : null;

  if (cache && cacheKey) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const raw = (await cached.json()) as Partial<CachedBootstrapEntry> & StoreBootstrapPayload;
        const payload =
          raw?.payload && typeof raw.payload === "object" && raw.payload.id
            ? raw.payload
            : raw?.id
              ? raw
              : null;
        const fetchedAt = typeof raw?.fetchedAt === "number" ? raw.fetchedAt : 0;
        if (payload && payload.id) {
          if (Date.now() - fetchedAt > BOOTSTRAP_FRESH_MS) {
            scheduleBootstrapRefresh(upstream, cache, cacheKey, fetchImpl, ctx);
          }
          return payload;
        }
      }
    } catch {
      // Ignore cache read failures and fall through to upstream fetch.
    }
  }

  const result = await fetchBootstrapFromOrigin(upstream, fetchImpl, BOOTSTRAP_TIMEOUT_MS);
  if (result.kind === "missing") return "missing";
  if (result.kind === "error") return null;

  if (cache && cacheKey) {
    await writeBootstrapCache(cache, cacheKey, result.payload);
  }
  return result.payload;
}

function injectEdgeBootstrap(
  html: string,
  host: string,
  payload: StoreBootstrapPayload,
  includeHeroPreload: boolean,
): string {
  const headIdx = html.indexOf("</head>");
  if (headIdx === -1) return html;

  const clientBootstrap = {
    host,
    id: payload.id,
    status: payload.status,
    paused: payload.paused,
    primary_origin: payload.primary_origin,
  };
  const safeJson = JSON.stringify(clientBootstrap).replace(/</g, "\\u003c");
  const scriptTag = `<script>window.__SATIO_STORE__=${safeJson};</script>`;
  const preloadTag =
    includeHeroPreload &&
    payload.status === "active" &&
    !payload.paused &&
    typeof payload.hero_image_url === "string" &&
    payload.hero_image_url
      ? buildHeroPreloadTag(payload.hero_image_url)
      : "";

  return `${html.slice(0, headIdx)}${preloadTag}${scriptTag}${html.slice(headIdx)}`;
}

const SECURITY_HEADERS: Record<string, string> = {
  "X-Frame-Options": "SAMEORIGIN",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Permissions-Policy": "camera=(self), microphone=(), geolocation=(self)",
  "Content-Security-Policy":
    "default-src 'self'; base-uri 'self'; frame-ancestors 'self'; object-src 'none'; form-action 'self'; script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com https://www.googletagmanager.com https://connect.facebook.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' https: data: blob:; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.up.railway.app https://cloudflareinsights.com https://www.google-analytics.com https://tiles.openfreemap.org https://api.geoapify.com; worker-src 'self' blob:; upgrade-insecure-requests",
};

function withSecurityHeaders(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v);
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** The apex to send `www.<own domain>` to; null for platform hosts and anything else. */
export function ownDomainApex(host: string, platform: boolean): string | null {
  if (platform || !host.startsWith("www.")) return null;
  const apex = host.slice(4);
  return apex.includes(".") ? apex : null;
}

/**
 * An own domain is a pair, apex and www (#415). The host to send this request to, or null to serve it: the other
 * half when the store says it is primary, and the apex when a www host belongs to no store (the apex is primary,
 * so www has no row of its own). An API that did not answer never causes a redirect.
 */
export function pairRedirect(host: string, platform: boolean, lookup: StoreBootstrapPayload | "missing" | null): string | null {
  if (platform || lookup === null) return null;
  if (lookup === "missing") return ownDomainApex(host, platform);
  let primary: string;
  try {
    primary = new URL(lookup.primary_origin ?? "").hostname.toLowerCase();
  } catch {
    return null;
  }
  const partner = host.startsWith("www.") ? host.slice(4) : `www.${host}`;
  return primary === partner ? primary : null;
}

/**
 * The SPA fallback, done here (`not_found_handling` is "none" in wrangler.jsonc): an unknown page gets index.html,
 * a missing /assets/* file (a chunk of an older build) gets an uncached 404. The built-in fallback would answer that
 * chunk with index.html under the immutable rule of `_headers`, and a browser would keep the HTML as the chunk for a
 * year, also after a rollback brings the file back. Only requests that match no file reach the worker for this.
 */
function withSpaFallback(assets: AssetFetcher): AssetFetcher {
  return {
    async fetch(input, init) {
      const res = await assets.fetch(input, init);
      if (res.status !== 404) return res;
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.pathname.startsWith("/assets/")) {
        return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
      }
      const index = new URL("/", url);
      return assets.fetch(input instanceof Request ? new Request(index, input) : index);
    },
  };
}

export async function handleRequest(
  request: Request,
  bindings: WorkerEnv,
  fetchImpl: typeof fetch = fetch,
  ctx?: ExecutionContextLike,
): Promise<Response> {
  const env: WorkerEnv = { ...bindings, ASSETS: withSpaFallback(bindings.ASSETS) };
  const url = new URL(request.url);
  if (isPostHogIngestPath(url.pathname)) {
    return proxyPostHogIngest(request, url, fetchImpl);
  }
  const host = url.hostname.toLowerCase();
  const origin = url.origin;
  const platform = isPlatformHost(host, env);
  const apiOrigin = env.API_ORIGIN || DEFAULT_API_ORIGIN;

  if (url.pathname === "/" && platform) {
    return Response.redirect(new URL("/landing/", url).toString(), 307);
  }

  if (url.pathname === "/llms.txt") {
    return new Response(buildLlmsTxt(origin, host, platform), {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Cache-Control": "public, max-age=300",
      },
    });
  }

  if (url.pathname === "/.well-known/ard.json") {
    return new Response(JSON.stringify(buildArdManifest(origin, host, platform), null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=300",
      },
    });
  }

  if (url.pathname === "/robots.txt" || url.pathname === "/sitemap.xml") {
    if (platform) {
      return env.ASSETS.fetch(new URL(`/landing${url.pathname}`, url));
    }
    const kind = url.pathname === "/robots.txt" ? "robots" : "sitemap";
    return proxySeo(kind, host, apiOrigin, fetchImpl);
  }

  if (url.pathname === "/manifest.json") {
    if (platform) return env.ASSETS.fetch(request);
    const apiBase = apiOrigin.trim().replace(/\/+$/, "");
    const upstream = `${apiBase}/api/public/pwa/manifest?host=${encodeURIComponent(host)}`;
    try {
      const res = await fetchImpl(upstream, { headers: { Accept: "application/manifest+json, application/json" } });
      if (!res.ok) return env.ASSETS.fetch(request);
      const headers = new Headers(res.headers);
      headers.set("Content-Type", "application/manifest+json; charset=utf-8");
      headers.set("Cache-Control", "public, max-age=300");
      return new Response(res.body, { status: 200, headers });
    } catch {
      return env.ASSETS.fetch(request);
    }
  }

  if (Object.hasOwn(PWA_PNG_ROUTES, url.pathname)) {
    const spec = PWA_PNG_ROUTES[url.pathname];
    if (platform) return env.ASSETS.fetch(new URL(spec.fallbackAsset, url));
    const apiBase = apiOrigin.trim().replace(/\/+$/, "");
    const upstream =
      `${apiBase}/api/public/pwa/icon.png?host=${encodeURIComponent(host)}` +
      `&size=${spec.size}&maskable=${spec.maskable ? 1 : 0}&opaque=${spec.opaque ? 1 : 0}`;
    try {
      const res = await fetchImpl(upstream, { headers: { Accept: "image/png" } });
      if (!res.ok) return env.ASSETS.fetch(new URL(spec.fallbackAsset, url));
      const headers = new Headers(res.headers);
      headers.set("Content-Type", "image/png");
      headers.set("Cache-Control", "public, max-age=300");
      return new Response(res.body, { status: 200, headers });
    } catch {
      return env.ASSETS.fetch(new URL(spec.fallbackAsset, url));
    }
  }

  if (url.pathname === "/pwa-icon.svg") {
    if (platform) return env.ASSETS.fetch(new URL("/favicon.svg", url));
    const apiBase = apiOrigin.trim().replace(/\/+$/, "");
    const maskable = url.searchParams.get("maskable") === "1" ? "&maskable=1" : "";
    const upstream = `${apiBase}/api/public/pwa/icon.svg?host=${encodeURIComponent(host)}${maskable}`;
    try {
      const res = await fetchImpl(upstream, { headers: { Accept: "image/svg+xml" } });
      if (!res.ok) return env.ASSETS.fetch(new URL("/favicon.svg", url));
      const headers = new Headers(res.headers);
      headers.set("Content-Type", "image/svg+xml; charset=utf-8");
      headers.set("Cache-Control", "public, max-age=300");
      return new Response(res.body, { status: 200, headers });
    } catch {
      return env.ASSETS.fetch(new URL("/favicon.svg", url));
    }
  }

  if (!platform && request.method === "GET" && isStoreHtmlRoute(url.pathname)) {
    const [assetRes, bootstrap] = await Promise.all([
      env.ASSETS.fetch(request),
      fetchStoreBootstrap(host, apiOrigin, fetchImpl, ctx),
    ]);
    const to = pairRedirect(host, platform, bootstrap);
    if (to) {
      const target = new URL(url.toString());
      target.hostname = to;
      return Response.redirect(target.toString(), 301);
    }
    if (bootstrap && bootstrap !== "missing") {
      const html = await assetRes.text();
      const injected = injectEdgeBootstrap(html, host, bootstrap, STORE_HOME_PATHS.has(url.pathname));
      if (injected !== html) {
        const headers = new Headers(assetRes.headers);
        headers.delete("content-length");
        return withSecurityHeaders(
          new Response(injected, { status: assetRes.status, statusText: assetRes.statusText, headers }),
        );
      }
      return withSecurityHeaders(
        new Response(html, { status: assetRes.status, statusText: assetRes.statusText, headers: assetRes.headers }),
      );
    }
    return withSecurityHeaders(assetRes);
  }

  return withSecurityHeaders(await env.ASSETS.fetch(request));
}

/** fetch() that sends requests for API_ORIGIN through the API service binding when there is one. */
export function apiFetch(env: WorkerEnv, fetchImpl: typeof fetch = fetch): typeof fetch {
  const api = env.API;
  if (!api) return fetchImpl;
  const base = (env.API_ORIGIN || DEFAULT_API_ORIGIN).trim().replace(/\/+$/, "");
  return ((input: RequestInfo | URL, init?: RequestInit) => {
    const href = input instanceof Request ? input.url : String(input);
    return href.startsWith(`${base}/`) ? api.fetch(input, init) : fetchImpl(input, init);
  }) as typeof fetch;
}

export default {
  fetch(request: Request, env: WorkerEnv, ctx?: ExecutionContextLike): Promise<Response> {
    // Same-host API: the browser makes no cross-origin call and no CORS preflight. The request keeps its Host and
    // CF-Connecting-IP, which the API uses for the store and the rate-limit bucket.
    if (env.API && new URL(request.url).pathname.startsWith("/api/")) return env.API.fetch(request);
    return handleRequest(request, env, apiFetch(env), ctx);
  },
};
