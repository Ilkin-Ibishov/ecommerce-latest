import { describe, it, expect, vi } from "vitest";
import { handleRequest, isPlatformHost, ownDomainApex, pairRedirect, type WorkerEnv } from "../../../../cloudflare/worker";

function makeEnv(overrides: Partial<WorkerEnv> = {}): { env: WorkerEnv; assetFetch: ReturnType<typeof vi.fn> } {
  const assetFetch = vi.fn(async (input: RequestInfo | URL) => {
    const u = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    return new Response(`asset:${u}`, { status: 200 });
  });
  return {
    assetFetch,
    env: {
      ASSETS: { fetch: assetFetch },
      PLATFORM_DOMAIN: "satio.website",
      API_ORIGIN: "https://api.example.test",
      ...overrides,
    },
  };
}

describe("Cloudflare storefront worker", () => {
  it("classifies platform apex, www, preview hosts, and store subdomains accurately", () => {
    const env = { PLATFORM_DOMAIN: "satio.website", LEGACY_PLATFORM_DOMAINS: "legacy.example" };
    for (const h of [
      "satio.website",
      "www.satio.website",
      "legacy.example",
      "www.legacy.example",
      "satio-storefront.ilkin.workers.dev",
      "satio-test.pages.dev",
      "ecommerce-latest-six.vercel.app",
      "localhost",
    ]) {
      expect(isPlatformHost(h, env)).toBe(true);
    }
    for (const h of ["gul.satio.website", "my-shop.legacy.example", "customshop.az"]) {
      expect(isPlatformHost(h, env)).toBe(false);
    }
  });

  it("moves the half of an own domain that is not primary to the one that is, never on an API failure (#415)", async () => {
    const { env } = makeEnv();
    const api = (status: number, body: unknown = {}) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
    // Apex primary: www has no row of its own.
    let res = await handleRequest(new Request("https://www.gulnar.az/az?x=1"), env, api(404) as unknown as typeof fetch);
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("https://gulnar.az/az?x=1");
    // www fallback: the apex row says www is primary.
    res = await handleRequest(new Request("https://gulnar.az/"), env, api(200, { id: "s1", status: "active", primary_origin: "https://www.gulnar.az" }) as unknown as typeof fetch);
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("https://www.gulnar.az/");
    // The primary half itself, and an API that failed, are served.
    res = await handleRequest(new Request("https://www.gulnar.az/"), env, api(200, { id: "s1", status: "active", primary_origin: "https://www.gulnar.az" }) as unknown as typeof fetch);
    expect(res.status).toBe(200);
    res = await handleRequest(new Request("https://www.gulnar.az/"), env, api(502) as unknown as typeof fetch);
    expect(res.status).toBe(200);
    expect(pairRedirect("www.satio.website", true, "missing")).toBeNull();
    expect(pairRedirect("gul.satio.website", false, { id: "s", primary_origin: "https://gulnar.az" })).toBeNull();
    expect(ownDomainApex("www.az", false)).toBeNull();
  });

  it("redirects / to /landing/ on platform hosts and serves landing SEO files from assets", async () => {
    const { env, assetFetch } = makeEnv();

    const rootRes = await handleRequest(new Request("https://satio.website/"), env);
    expect(rootRes.status).toBe(307);
    expect(rootRes.headers.get("location")).toBe("https://satio.website/landing/");
    expect(assetFetch).not.toHaveBeenCalled();

    const robotsRes = await handleRequest(new Request("https://www.satio.website/robots.txt"), env);
    expect(robotsRes.status).toBe(200);
    expect(await robotsRes.text()).toBe("asset:https://www.satio.website/landing/robots.txt");

    const sitemapRes = await handleRequest(new Request("https://satio.website/sitemap.xml"), env);
    expect(sitemapRes.status).toBe(200);
    expect(await sitemapRes.text()).toBe("asset:https://satio.website/landing/sitemap.xml");
  });

  it("serves store SPA on / and proxies per-store SEO to API_ORIGIN for store hosts", async () => {
    const { env, assetFetch } = makeEnv();
    const upstreamFetch = vi.fn(async () => new Response("User-agent: *\nSitemap: https://gul.satio.website/sitemap.xml", {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    }));

    const rootRes = await handleRequest(new Request("https://gul.satio.website/"), env, upstreamFetch);
    expect(rootRes.status).toBe(200);
    expect(rootRes.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(rootRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(rootRes.headers.get("content-security-policy")).toContain("frame-ancestors 'self'");
    expect(await rootRes.text()).toBe("asset:https://gul.satio.website/");
    expect(assetFetch).toHaveBeenCalledTimes(1);

    const robotsRes = await handleRequest(new Request("https://gul.satio.website/robots.txt"), env, upstreamFetch);
    expect(robotsRes.status).toBe(200);
    expect(robotsRes.headers.get("cache-control")).toBe("public, max-age=300");
    expect(upstreamFetch).toHaveBeenCalledWith(
      "https://api.example.test/api/public/seo/robots?host=gul.satio.website",
      expect.objectContaining({ headers: { Accept: "text/plain" } }),
    );

    const sitemapRes = await handleRequest(new Request("https://customshop.az/sitemap.xml"), env, upstreamFetch);
    expect(sitemapRes.status).toBe(200);
    expect(upstreamFetch).toHaveBeenLastCalledWith(
      "https://api.example.test/api/public/seo/sitemap?host=customshop.az",
      expect.objectContaining({ headers: { Accept: "application/xml, text/xml" } }),
    );
  });

  it("returns 502 cleanly if upstream SEO fetch throws", async () => {
    const { env } = makeEnv();
    const failingFetch = vi.fn(async () => {
      throw new Error("network down");
    });

    const res = await handleRequest(new Request("https://gul.satio.website/robots.txt"), env, failingFetch);
    expect(res.status).toBe(502);
    expect(await res.text()).toContain("User-agent: *");
  });

  it("serves static manifest/icons on platform hosts and proxies per-host manifest/icons on store hosts (#406)", async () => {
    const { env, assetFetch } = makeEnv();
    const upstreamFetch = vi.fn(async (url: string) => {
      if (url.includes("/pwa/manifest")) {
        return new Response(JSON.stringify({ name: "Gül" }), { status: 200 });
      }
      if (url.includes("/pwa/icon.png")) {
        return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
      }
      return new Response("<svg/>", { status: 200, headers: { "Content-Type": "image/svg+xml" } });
    });

    const platformManifest = await handleRequest(new Request("https://satio.website/manifest.json"), env, upstreamFetch);
    expect(platformManifest.status).toBe(200);
    const platformTouch = await handleRequest(new Request("https://satio.website/apple-touch-icon.png"), env, upstreamFetch);
    expect(platformTouch.status).toBe(200);
    expect(await platformTouch.text()).toBe("asset:https://satio.website/icon-192.png");
    expect(assetFetch).toHaveBeenCalledTimes(2);
    expect(upstreamFetch).not.toHaveBeenCalled();

    const storeManifest = await handleRequest(new Request("https://gul.satio.website/manifest.json"), env, upstreamFetch);
    expect(storeManifest.status).toBe(200);
    expect(storeManifest.headers.get("content-type")).toContain("application/manifest+json");
    expect(upstreamFetch).toHaveBeenCalledWith(
      "https://api.example.test/api/public/pwa/manifest?host=gul.satio.website",
      expect.any(Object),
    );

    const storePng = await handleRequest(new Request("https://gul.satio.website/pwa-icon-192.png"), env, upstreamFetch);
    expect(storePng.status).toBe(200);
    expect(storePng.headers.get("content-type")).toBe("image/png");
    expect(upstreamFetch).toHaveBeenCalledWith(
      "https://api.example.test/api/public/pwa/icon.png?host=gul.satio.website&size=192&maskable=0&opaque=0",
      expect.any(Object),
    );

    const storeMaskable = await handleRequest(new Request("https://gul.satio.website/pwa-icon-512-maskable.png"), env, upstreamFetch);
    expect(storeMaskable.status).toBe(200);
    expect(upstreamFetch).toHaveBeenCalledWith(
      "https://api.example.test/api/public/pwa/icon.png?host=gul.satio.website&size=512&maskable=1&opaque=1",
      expect.any(Object),
    );

    const storeTouch = await handleRequest(new Request("https://gul.satio.website/apple-touch-icon.png"), env, upstreamFetch);
    expect(storeTouch.status).toBe(200);
    expect(upstreamFetch).toHaveBeenCalledWith(
      "https://api.example.test/api/public/pwa/icon.png?host=gul.satio.website&size=180&maskable=0&opaque=1",
      expect.any(Object),
    );

    const storeIcon = await handleRequest(new Request("https://gul.satio.website/pwa-icon.svg?maskable=1"), env, upstreamFetch);
    expect(storeIcon.status).toBe(200);
    expect(upstreamFetch).toHaveBeenLastCalledWith(
      "https://api.example.test/api/public/pwa/icon.svg?host=gul.satio.website&maskable=1",
      expect.any(Object),
    );
  });

  it("serves valid /llms.txt and /.well-known/ard.json for both platform and store hosts", async () => {
    const { env } = makeEnv();

    const llmsStore = await handleRequest(new Request("https://gul.satio.website/llms.txt"), env);
    expect(llmsStore.status).toBe(200);
    expect(llmsStore.headers.get("content-type")).toContain("text/markdown");
    const llmsBody = await llmsStore.text();
    expect(llmsBody).toMatch(/^# gul\.satio\.website/m);
    expect(llmsBody).toContain("](https://gul.satio.website/");

    const ardStore = await handleRequest(new Request("https://gul.satio.website/.well-known/ard.json"), env);
    expect(ardStore.status).toBe(200);
    expect(ardStore.headers.get("content-type")).toContain("application/json");
    const ardJson = JSON.parse(await ardStore.text());
    expect(Array.isArray(ardJson.entries)).toBe(true);
    expect(ardJson.entries[0].identifier).toBe("urn:air:gul.satio.website:web:storefront");
    expect(ardJson.entries[0].url).toBe("https://gul.satio.website/llms.txt");
  });

  it("injects edge store bootstrap and hero image preload into store HTML on /az", async () => {
    const html = "<!DOCTYPE html><html><head><title>Satio</title></head><body><div id=\"root\"></div></body></html>";
    const assetFetch = vi.fn(async () => new Response(html, { status: 200, headers: { "Content-Type": "text/html" } }));
    const env: WorkerEnv = {
      ASSETS: { fetch: assetFetch },
      PLATFORM_DOMAIN: "satio.website",
      API_ORIGIN: "https://api.example.test",
    };
    const upstreamFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          id: "00000000-0000-4000-8000-000000000001",
          slug: "gul",
          status: "active",
          paused: false,
          primary_origin: "https://gul.satio.website",
          hero_image_url: "https://images.unsplash.com/photo-1549465220-1a8b9238cd48?w=800",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await handleRequest(new Request("https://gul.satio.website/az"), env, upstreamFetch);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('<link rel="preload" as="image" fetchpriority="high"');
    expect(body).toContain("https://wsrv.nl/");
    expect(body).toContain("window.__SATIO_STORE__=");
    expect(body).toContain("00000000-0000-4000-8000-000000000001");
  });
});
