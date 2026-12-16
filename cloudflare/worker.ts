/**
 * Edge router for Satio storefront & landing on Cloudflare Workers Static Assets.
 * Invoked only for `/`, `/robots.txt`, and `/sitemap.xml` (`run_worker_first`);
 * all other static assets and SPA routes are served directly by Cloudflare Assets.
 */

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
}

const DEFAULT_PLATFORM_DOMAIN = "satio.website";
const DEFAULT_LEGACY_DOMAINS = "";
const DEFAULT_API_ORIGIN = "https://api-production-2c05c05d.up.railway.app";

export function isPlatformHost(
  hostname: string,
  env: Pick<WorkerEnv, "PLATFORM_DOMAIN" | "LEGACY_PLATFORM_DOMAINS">,
): boolean {
  const host = hostname.toLowerCase().replace(/:\d+$/, "");
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host.endsWith(".workers.dev") ||
    host.endsWith(".pages.dev") ||
    host.endsWith(".vercel.app")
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

const SECURITY_HEADERS: Record<string, string> = {
  "X-Frame-Options": "SAMEORIGIN",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
  "Content-Security-Policy":
    "default-src 'self'; base-uri 'self'; frame-ancestors 'self'; object-src 'none'; form-action 'self'; script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com https://www.googletagmanager.com https://connect.facebook.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' https: data: blob:; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.up.railway.app https://cloudflareinsights.com https://www.google-analytics.com; upgrade-insecure-requests",
};

function withSecurityHeaders(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v);
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export async function handleRequest(
  request: Request,
  env: WorkerEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  const platform = isPlatformHost(host, env);

  if (url.pathname === "/" && platform) {
    return Response.redirect(new URL("/landing/", url).toString(), 307);
  }

  if (url.pathname === "/robots.txt" || url.pathname === "/sitemap.xml") {
    if (platform) {
      return env.ASSETS.fetch(new URL(`/landing${url.pathname}`, url));
    }
    const kind = url.pathname === "/robots.txt" ? "robots" : "sitemap";
    return proxySeo(kind, host, env.API_ORIGIN || DEFAULT_API_ORIGIN, fetchImpl);
  }

  if (url.pathname === "/manifest.json") {
    if (platform) return env.ASSETS.fetch(request);
    const apiBase = (env.API_ORIGIN || DEFAULT_API_ORIGIN).trim().replace(/\/+$/, "");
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

  if (url.pathname === "/pwa-icon.svg") {
    const apiBase = (env.API_ORIGIN || DEFAULT_API_ORIGIN).trim().replace(/\/+$/, "");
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

  return withSecurityHeaders(await env.ASSETS.fetch(request));
}

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleRequest(request, env);
  },
};
