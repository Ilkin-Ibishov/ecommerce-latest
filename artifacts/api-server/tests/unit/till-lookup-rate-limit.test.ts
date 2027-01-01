/**
 * The till lookup has its own 300/min bucket, so typing a search never uses up the general limit that
 * "Complete sale" needs. Real rate limiters on an ephemeral express app. The #702 buckets are in
 * api-rate-limits.test.ts.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createRequire } from "node:module";

vi.mock("../../src/lib/otp", () => ({ normalizePhone: (p: string) => p }));

let server: Server | undefined;
let baseUrl = "";
let anonMax = 0;

// Each case gets fresh limiter stores: the limiters are module-level singletons.
async function startApp() {
  vi.resetModules();
  delete process.env.E2E_DISABLE_GLOBAL_RATELIMIT;
  const { TILL_LOOKUP_PATH, apiRateLimits, tillLookupRateLimit, ANON_IP_MAX } = await import("../../src/middlewares/rateLimits");
  const apiRequire = createRequire(new URL("../../package.json", import.meta.url));
  const express = apiRequire("express") as typeof import("express");
  const app = express();
  app.use(TILL_LOOKUP_PATH, tillLookupRateLimit);
  app.use(apiRateLimits);
  anonMax = ANON_IP_MAX;
  app.use((_req, res) => {
    res.status(200).end();
  });
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function hit(path: string, count: number): Promise<number[]> {
  const statuses: number[] = [];
  for (let start = 0; start < count; start += 50) {
    const chunk = Array.from({ length: Math.min(50, count - start) }, () =>
      fetch(`${baseUrl}${path}`).then((r) => r.status),
    );
    statuses.push(...(await Promise.all(chunk)));
  }
  return statuses;
}

const LOOKUP = "/api/admin/counter/lookup?q=400638";

afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
});

describe("till lookup rate limit", () => {
  it("101 lookups all answer 200, and a sale request still answers 200 afterwards", async () => {
    await startApp();
    const lookups = await hit(LOOKUP, 101);
    expect(lookups.every((s) => s === 200)).toBe(true);
    expect((await hit("/api/admin/counter/sales", 1))[0]).toBe(200);
  });

  it("after the general limit the next request is 429, while a lookup still answers 200", async () => {
    await startApp();
    expect((await hit("/api/admin/counter/sales", anonMax)).every((s) => s === 200)).toBe(true);
    expect((await hit("/api/admin/counter/sales", 1))[0]).toBe(429);
    expect((await hit(LOOKUP, 1))[0]).toBe(200);
  });

  it("lookups themselves answer 429 after 300 in a minute", async () => {
    await startApp();
    const statuses = await hit(LOOKUP, 301);
    expect(statuses.slice(0, 300).every((s) => s === 200)).toBe(true);
    expect(statuses[300]).toBe(429);
  });
});
