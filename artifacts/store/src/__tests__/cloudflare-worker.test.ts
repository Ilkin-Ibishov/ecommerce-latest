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

  it("injects window.__SATIO_STORE__ on non-home storefront and admin HTML routes without hero preload, and skips static assets", async () => {
    const html = "<!DOCTYPE html><html><head><title>Satio</title></head><body><div id=\"root\"></div></body></html>";
    const assetFetch = vi.fn(async (input: RequestInfo | URL) => {
      const u = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (u.includes("/assets/") || u.endsWith(".png")) {
        return new Response("binary-asset", { status: 200 });
      }
      return new Response(html, { status: 200, headers: { "Content-Type": "text/html" } });
    });
    const env: WorkerEnv = {
      ASSETS: { fetch: assetFetch },
      PLATFORM_DOMAIN: "satio.website",
      API_ORIGIN: "https://api.example.test",
    };
    const upstreamFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          id: "00000000-0000-4000-8000-000000000002",
          slug: "gul",
          status: "active",
          paused: false,
          primary_origin: "https://gul.satio.website",
          hero_image_url: "https://images.unsplash.com/photo-1549465220-1a8b9238cd48?w=800",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    for (const path of ["/az/products", "/az/products/usb-c-3.1", "/ru/categories/gifts", "/en/products/watch", "/admin", "/admin/orders"]) {
      const res = await handleRequest(new Request(`https://gul.satio.website${path}`), env, upstreamFetch);
      expect(res.status).toBe(200);
      const body = await res.text();
      expect(body).toContain("window.__SATIO_STORE__=");
      expect(body).toContain("00000000-0000-4000-8000-000000000002");
      expect(body).not.toContain('<link rel="preload" as="image"');
    }

    const callsBeforeStatic = upstreamFetch.mock.calls.length;
    const assetRes = await handleRequest(new Request("https://gul.satio.website/assets/index-123.js"), env, upstreamFetch);
    expect(await assetRes.text()).toBe("binary-asset");
    const extRes = await handleRequest(new Request("https://gul.satio.website/az/logo.png"), env, upstreamFetch);
    expect(await extRes.text()).toBe("binary-asset");
    expect(upstreamFetch.mock.calls.length).toBe(callsBeforeStatic);
  });

  it("caches store-by-host bootstrap responses in caches.default for 600s and serves fresh hits without upstream fetch", async () => {
    const html = "<!DOCTYPE html><html><head><title>Satio</title></head><body><div id=\"root\"></div></body></html>";
    const assetFetch = vi.fn(async () => new Response(html, { status: 200, headers: { "Content-Type": "text/html" } }));
    const env: WorkerEnv = {
      ASSETS: { fetch: assetFetch },
      PLATFORM_DOMAIN: "satio.website",
      API_ORIGIN: "https://api.example.test",
    };
    const storeCache = new Map<string, Response>();
    const matchMock = vi.fn(async (req: RequestInfo | URL) => {
      const key = typeof req === "string" ? req : req instanceof URL ? req.toString() : req.url;
      return storeCache.get(key)?.clone();
    });
    const putMock = vi.fn(async (req: RequestInfo | URL, res: Response) => {
      const key = typeof req === "string" ? req : req instanceof URL ? req.toString() : req.url;
      expect(res.headers.get("cache-control")).toBe("public, max-age=600");
      storeCache.set(key, res);
    });
    vi.stubGlobal("caches", { default: { match: matchMock, put: putMock } });

    try {
      const upstreamFetch = vi.fn(async () =>
        new Response(
          JSON.stringify({
            id: "00000000-0000-4000-8000-000000000003",
            status: "active",
            paused: false,
            primary_origin: "https://cached.satio.website",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      const waitUntil = vi.fn();

      const first = await handleRequest(new Request("https://cached.satio.website/az"), env, upstreamFetch, { waitUntil });
      expect(await first.text()).toContain("00000000-0000-4000-8000-000000000003");
      expect(upstreamFetch).toHaveBeenCalledTimes(1);
      expect(putMock).toHaveBeenCalledTimes(1);
      expect(waitUntil).not.toHaveBeenCalled();

      const second = await handleRequest(new Request("https://cached.satio.website/az/products"), env, upstreamFetch, { waitUntil });
      expect(await second.text()).toContain("00000000-0000-4000-8000-000000000003");
      expect(upstreamFetch).toHaveBeenCalledTimes(1);
      expect(matchMock).toHaveBeenCalledTimes(2);
      expect(waitUntil).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("returns stale (>15s) cached bootstrap immediately and refreshes in background via ctx.waitUntil", async () => {
    const html = "<!DOCTYPE html><html><head><title>Satio</title></head><body><div id=\"root\"></div></body></html>";
    const assetFetch = vi.fn(async () => new Response(html, { status: 200, headers: { "Content-Type": "text/html" } }));
    const env: WorkerEnv = {
      ASSETS: { fetch: assetFetch },
      PLATFORM_DOMAIN: "satio.website",
      API_ORIGIN: "https://api.example.test",
    };
    const cacheUrl = "https://api.example.test/api/public/store-by-host?host=stale.satio.website";
    const storeCache = new Map<string, Response>([
      [
        cacheUrl,
        new Response(
          JSON.stringify({
            payload: {
              id: "00000000-0000-4000-8000-000000000004",
              status: "active",
              paused: false,
              primary_origin: "https://stale.satio.website",
            },
            fetchedAt: Date.now() - 20_000,
          }),
          { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=600" } },
        ),
      ],
    ]);
    const matchMock = vi.fn(async (req: RequestInfo | URL) => {
      const key = typeof req === "string" ? req : req instanceof URL ? req.toString() : req.url;
      return storeCache.get(key)?.clone();
    });
    const putMock = vi.fn(async (req: RequestInfo | URL, res: Response) => {
      const key = typeof req === "string" ? req : req instanceof URL ? req.toString() : req.url;
      storeCache.set(key, res);
    });
    vi.stubGlobal("caches", { default: { match: matchMock, put: putMock } });

    try {
      let resolveRefresh!: (r: Response) => void;
      const upstreamFetch = vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveRefresh = resolve;
          }),
      );
      const pendingTasks: Promise<unknown>[] = [];
      const waitUntil = vi.fn((p: Promise<unknown>) => {
        pendingTasks.push(p);
      });

      const res = await handleRequest(
        new Request("https://stale.satio.website/admin"),
        env,
        upstreamFetch as unknown as typeof fetch,
        { waitUntil },
      );

      // Response resolves immediately with stale payload before upstream refresh completes
      expect(res.status).toBe(200);
      expect(await res.text()).toContain("00000000-0000-4000-8000-000000000004");
      expect(waitUntil).toHaveBeenCalledTimes(1);
      expect(upstreamFetch).toHaveBeenCalledTimes(1);
      expect(putMock).not.toHaveBeenCalled();

      // Complete background refresh and verify cache is updated
      resolveRefresh(
        new Response(
          JSON.stringify({
            id: "00000000-0000-4000-8000-000000000004",
            status: "active",
            paused: true,
            primary_origin: "https://stale.satio.website",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      await Promise.all(pendingTasks);
      expect(putMock).toHaveBeenCalledTimes(1);
      const updated = (await storeCache.get(cacheUrl)?.clone().json()) as { payload: { paused: boolean } };
      expect(updated.payload.paused).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("proxies /ingest/static/* and /ingest/array/* to eu-assets and other /ingest/* paths to eu.i.posthog.com while stripping cookies", async () => {
    const { env, assetFetch } = makeEnv();
    const seen: Array<{ url: string; method: string; headers: Headers; body: string }> = [];
    const upstreamFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init);
      seen.push({
        url: req.url,
        method: req.method,
        headers: new Headers(req.headers),
        body: req.method === "POST" ? await req.text() : "",
      });
      return new Response("ok-ph", {
        status: 200,
        headers: {
          "Content-Type": "application/javascript",
          "Cache-Control": "public, max-age=3600",
          "Set-Cookie": "ph_upstream=1; Path=/",
        },
      });
    });

    const staticRes = await handleRequest(
      new Request("https://satio.website/ingest/static/array.js?v=1", {
        headers: { Cookie: "platform_session=secret; sb-token=jwt", Authorization: "Bearer secret-jwt" },
      }),
      env,
      upstreamFetch as unknown as typeof fetch,
    );
    expect(staticRes.status).toBe(200);
    expect(await staticRes.text()).toBe("ok-ph");
    expect(staticRes.headers.get("set-cookie")).toBeNull();

    const arrayRes = await handleRequest(
      new Request("https://gul.satio.website/ingest/array/phc_123/config.js"),
      env,
      upstreamFetch as unknown as typeof fetch,
    );
    expect(arrayRes.status).toBe(200);

    const eventRes = await handleRequest(
      new Request("https://gul.satio.website/ingest/e/?ip=0&_=1700", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: "sb-access-token=secret",
          Authorization: "Bearer secret",
        },
        body: JSON.stringify({ event: "$pageview" }),
      }),
      env,
      upstreamFetch as unknown as typeof fetch,
    );
    expect(eventRes.status).toBe(200);
    expect(assetFetch).not.toHaveBeenCalled();

    expect(seen.map((s) => s.url)).toEqual([
      "https://eu-assets.i.posthog.com/static/array.js?v=1",
      "https://eu-assets.i.posthog.com/array/phc_123/config.js",
      "https://eu.i.posthog.com/e/?ip=0&_=1700",
    ]);
    for (const call of seen) {
      expect(call.headers.get("cookie")).toBeNull();
      expect(call.headers.get("authorization")).toBeNull();
    }
    expect(seen[2].method).toBe("POST");
    expect(seen[2].body).toBe('{"event":"$pageview"}');
  });

  it("returns 502 cleanly when PostHog upstream throws and keeps CSP free of external PostHog hosts", async () => {
    const { env } = makeEnv();
    const failRes = await handleRequest(
      new Request("https://satio.website/ingest/e/?ip=0", { method: "POST", body: "{}" }),
      env,
      vi.fn(async () => {
        throw new Error("posthog down");
      }) as unknown as typeof fetch,
    );
    expect(failRes.status).toBe(502);

    const pageRes = await handleRequest(new Request("https://satio.website/landing/"), env);
    const csp = pageRes.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).not.toContain("posthog.com");
  });

  it("answers a missing /assets file with an uncached 404 and any other unknown path with the app", async () => {
    const assets = vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(input instanceof Request ? input.url : input).pathname;
      return path === "/" ? new Response("app", { status: 200 }) : new Response(null, { status: 404 });
    });
    const { env } = makeEnv({ ASSETS: { fetch: assets } });
    const chunk = await handleRequest(new Request("https://satio.website/assets/old-abc123.js"), env);
    expect(chunk.status).toBe(404);
    expect(chunk.headers.get("cache-control")).toBe("no-store");
    const page = await handleRequest(new Request("https://satio.website/platform/stores"), env);
    expect(page.status).toBe(200);
    expect(await page.text()).toBe("app");
  });
});
