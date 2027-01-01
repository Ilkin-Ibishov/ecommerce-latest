/**
 * #702: the general API limits. A signed-in request has its own bucket, a request with no token shares the
 * per-IP bucket, every request counts toward a per-IP ceiling, and the Worker's bootstrap reads have their own.
 * A 429 answers JSON with code "rate_limited", a Retry-After header and a warn log line.
 * Real rate limiters on an ephemeral express app (all requests come from 127.0.0.1).
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createRequire } from "node:module";

const warn = vi.hoisted(() => vi.fn());
vi.mock("../../src/lib/otp", () => ({ normalizePhone: (p: string) => p }));
vi.mock("../../src/lib/logger", () => ({ logger: { warn, info: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

type Limits = typeof import("../../src/middlewares/rateLimits");
let server: Server | undefined;
let baseUrl = "";
let L: Limits;

async function startApp() {
  vi.resetModules();
  warn.mockClear();
  delete process.env.E2E_DISABLE_GLOBAL_RATELIMIT;
  L = await import("../../src/middlewares/rateLimits");
  const apiRequire = createRequire(new URL("../../package.json", import.meta.url));
  const express = apiRequire("express") as typeof import("express");
  const app = express();
  app.use(L.apiRateLimits);
  app.use((_req, res) => {
    res.status(200).end();
  });
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const token = (n: number | string) => `tok-${n}-${"x".repeat(48)}`;

async function hit(path: string, count: number, auth?: (i: number) => string): Promise<Response[]> {
  const out: Response[] = [];
  for (let start = 0; start < count; start += 50) {
    const chunk = Array.from({ length: Math.min(50, count - start) }, (_, j) => {
      const i = start + j;
      return fetch(`${baseUrl}${path}`, auth ? { headers: { Authorization: `Bearer ${auth(i)}` } } : undefined);
    });
    out.push(...(await Promise.all(chunk)));
  }
  return out;
}
const statuses = (rs: Response[]) => rs.map((r) => r.status);

afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
});

describe("general API rate limits (#702)", () => {
  it("two signed-in users on one IP each get their own bucket", async () => {
    await startApp();
    const a = statuses(await hit("/api/admin/team", L.SIGNED_IN_MAX + 1, () => token("a")));
    expect(a.slice(0, L.SIGNED_IN_MAX).every((s) => s === 200)).toBe(true);
    expect(a[L.SIGNED_IN_MAX]).toBe(429);
    expect(statuses(await hit("/api/admin/team", 1, () => token("b")))[0]).toBe(200);
  });

  it("requests with no token share a larger per-IP bucket, and the 429 is readable", async () => {
    await startApp();
    const rs = await hit("/api/products", L.ANON_IP_MAX + 1);
    expect(statuses(rs).slice(0, L.ANON_IP_MAX).every((s) => s === 200)).toBe(true);
    const last = rs[L.ANON_IP_MAX];
    expect(last.status).toBe(429);
    expect(Number(last.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await last.json()).toEqual({ error: "Too many requests, please try again later", code: "rate_limited" });
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ limiter: "global", path: "/api/products" }), "rate limit hit");
  });

  it("\"Bearer undefined\" counts as no token", async () => {
    await startApp();
    const rs = statuses(await hit("/api/orders/mine", L.SIGNED_IN_MAX + 1, () => "undefined"));
    expect(rs.every((s) => s === 200)).toBe(true);
  });

  it("a new fake token per request is still stopped by the per-IP ceiling", async () => {
    await startApp();
    const rs = statuses(await hit("/api/admin/team", L.IP_CEILING_MAX + 1, (i) => token(i)));
    expect(rs.slice(0, L.IP_CEILING_MAX).every((s) => s === 200)).toBe(true);
    expect(rs[L.IP_CEILING_MAX]).toBe(429);
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ limiter: "ip_ceiling" }), "rate limit hit");
  });

  it("the Worker's bootstrap reads have their own bucket and leave the general one alone", async () => {
    await startApp();
    const boot = statuses(await hit("/api/public/store-by-host?host=a.satio.website", L.ANON_IP_MAX + 50));
    expect(boot.every((s) => s === 200)).toBe(true);
    expect(statuses(await hit("/api/public/seo/robots?host=a.satio.website", 1))[0]).toBe(200);
    expect(statuses(await hit("/api/products", 1))[0]).toBe(200);
  });

  it("bootstrap reads answer 429 after their own limit", async () => {
    await startApp();
    const rs = statuses(await hit("/api/public/pwa/manifest?host=a.satio.website", L.EDGE_READ_MAX + 1));
    expect(rs.slice(0, L.EDGE_READ_MAX).every((s) => s === 200)).toBe(true);
    expect(rs[L.EDGE_READ_MAX]).toBe(429);
  });

  it("Evolution webhook path skips general and IP-ceiling buckets", async () => {
    await startApp();
    const rs = statuses(await hit(L.EVOLUTION_WEBHOOK_PATH, L.ANON_IP_MAX + 10));
    expect(rs.every((s) => s === 200)).toBe(true);
    expect(statuses(await hit("/api/products", 1))[0]).toBe(200);
  });
});
