import { describe, it, expect, vi } from "vitest";
import { handleRequest, isPlatformHost, type WorkerEnv } from "../../../../cloudflare/worker";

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
      LEGACY_PLATFORM_DOMAINS: "ilk-electronics.xyz",
      API_ORIGIN: "https://api.example.test",
      ...overrides,
    },
  };
}

describe("Cloudflare storefront worker", () => {
  it("classifies platform apex, www, preview hosts, and store subdomains accurately", () => {
    const env = { PLATFORM_DOMAIN: "satio.website", LEGACY_PLATFORM_DOMAINS: "ilk-electronics.xyz" };
    for (const h of [
      "satio.website",
      "www.satio.website",
      "ilk-electronics.xyz",
      "www.ilk-electronics.xyz",
      "satio-storefront.ilkin.workers.dev",
      "satio-test.pages.dev",
      "ecommerce-latest-six.vercel.app",
      "localhost",
    ]) {
      expect(isPlatformHost(h, env)).toBe(true);
    }
    for (const h of ["gul.satio.website", "my-shop.ilk-electronics.xyz", "customshop.az"]) {
      expect(isPlatformHost(h, env)).toBe(false);
    }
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
});
