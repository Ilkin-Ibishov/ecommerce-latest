import { describe, it, expect, vi } from "vitest";
import worker, { apiFetch, type WorkerEnv } from "../../../../cloudflare/worker";

// docs/design-notes/api-on-workers.md: with an API service binding, API traffic goes to the API Worker.
function env(withBinding: boolean) {
  const api = vi.fn(async () => new Response("api", { status: 200 }));
  const assets = vi.fn(async () => new Response("asset", { status: 200 }));
  const e: WorkerEnv = {
    ASSETS: { fetch: assets },
    API_ORIGIN: "https://api.example.test/",
    ...(withBinding ? { API: { fetch: api } } : {}),
  };
  return { e, api, assets };
}

describe("API service binding", () => {
  it("sends same-host /api/* to the binding with the original request", async () => {
    const { e, api, assets } = env(true);
    const req = new Request("https://gul.satio.website/api/public/store-by-host", {
      headers: { "cf-connecting-ip": "5.6.7.8" },
    });
    const res = await worker.fetch(req, e);
    expect(await res.text()).toBe("api");
    expect(api).toHaveBeenCalledWith(req);
    expect(assets).not.toHaveBeenCalled();
  });

  it("routes only API_ORIGIN URLs through the binding", async () => {
    const { e, api } = env(true);
    const net = vi.fn(async () => new Response("net"));
    const f = apiFetch(e, net as unknown as typeof fetch);
    await f("https://api.example.test/api/public/seo/robots?host=x");
    await f("https://eu.i.posthog.com/e");
    expect(api).toHaveBeenCalledTimes(1);
    expect(net).toHaveBeenCalledTimes(1);
  });

  it("changes nothing without the binding", async () => {
    const { e, assets } = env(false);
    const net = vi.fn();
    expect(apiFetch(e, net as unknown as typeof fetch)).toBe(net);
    await worker.fetch(new Request("https://gul.satio.website/api/healthz"), e);
    expect(assets).toHaveBeenCalled();
  });
});
