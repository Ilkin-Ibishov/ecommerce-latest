import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

const mocks = vi.hoisted(() => ({
  domainRow: null as unknown,
  domainCalls: 0,
  primaryDomainRow: null as unknown,
  bannerRow: null as unknown,
  featuredProductRow: null as unknown,
  planState: { state: "active", pause_reason: null as string | null },
  planCallOrder: [] as string[],
}));

vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: () => ({
    from: (table: string) => {
      if (table === "banners") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({
                    maybeSingle: async () => ({ data: mocks.bannerRow, error: null }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "products") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  gt: () => ({
                    order: () => ({
                      limit: () => ({
                        maybeSingle: async () => ({ data: mocks.featuredProductRow, error: null }),
                      }),
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table !== "store_domains") {
        throw new Error(`Unexpected table ${table}`);
      }
      return {
        select: (cols: string) => {
          if (cols.includes("stores!inner")) {
            return {
              ilike: () => ({
                maybeSingle: async () => {
                  mocks.domainCalls += 1;
                  return { data: mocks.domainRow, error: null };
                },
              }),
            };
          }
          return {
            eq: () => ({
              eq: () => ({
                not: () => ({
                  maybeSingle: async () => {
                    mocks.planCallOrder.push("primary:start");
                    await new Promise((r) => setTimeout(r, 10));
                    mocks.planCallOrder.push("primary:end");
                    return { data: mocks.primaryDomainRow, error: null };
                  },
                }),
              }),
            }),
          };
        },
      };
    },
  }),
  getSupabase: () => ({}),
}));

vi.mock("../../src/lib/platform/plan-io", () => ({
  loadPlanState: async () => {
    mocks.planCallOrder.push("plan:start");
    await new Promise((r) => setTimeout(r, 10));
    mocks.planCallOrder.push("plan:end");
    return mocks.planState;
  },
}));

import { storeContext } from "../../src/middlewares/storeContext";
import storeByHostRouter from "../../src/routes/store-by-host";
import {
  getCachedStoreByHost,
  getStoreHostCacheEpoch,
  invalidateStoreHostCache,
  setCachedStoreByHost,
} from "../../src/lib/store-host-cache";
import { readJson } from "../helpers/http.js";

describe("storeContext host cache & store-by-host concurrency", () => {
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    invalidateStoreHostCache();
    mocks.domainCalls = 0;
    mocks.planCallOrder = [];
    mocks.domainRow = {
      verified_at: "2026-12-01T00:00:00Z",
      stores: { id: "store-a", slug: "alpha", status: "active" },
    };
    mocks.primaryDomainRow = { hostname: "alpha.satio.website" };
    mocks.bannerRow = { image_url: "https://cdn.example/hero.webp" };
    mocks.featuredProductRow = {
      product_images: [
        { url: "https://cdn.example/second.webp", sort_order: 2 },
        { url: "https://cdn.example/first.webp", sort_order: 1 },
      ],
    };
    mocks.planState = { state: "active", pause_reason: null };

    const app = express();
    app.use((req, _res, next) => {
      (req as unknown as { log: Record<string, () => void> }).log = {
        info: () => {},
        warn: () => {},
        error: () => {},
      };
      next();
    });
    app.use("/api", storeContext, storeByHostRouter);
    app.get("/api/ping", (req, res) => {
      res.json({ storeId: req.store?.id });
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("caches active verified store lookups across requests and evicts by storeId", async () => {
    vi.stubEnv("NODE_ENV", "production");

    const r1 = await fetch(`${baseUrl}/api/ping`, { headers: { "x-store-host": "alpha.test.satio.website" } });
    const r2 = await fetch(`${baseUrl}/api/ping`, { headers: { "x-store-host": "ALPHA.test.satio.website" } });
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(await readJson(r2)).toEqual({ storeId: "store-a" });
    expect(mocks.domainCalls).toBe(1);

    invalidateStoreHostCache("store-a");
    await fetch(`${baseUrl}/api/ping`, { headers: { "x-store-host": "alpha.test.satio.website" } });
    expect(mocks.domainCalls).toBe(2);
  });

  it("does not cache non-active or missing store lookups and expires after 30s TTL", async () => {
    vi.stubEnv("NODE_ENV", "production");

    mocks.domainRow = {
      verified_at: "2026-12-01T00:00:00Z",
      stores: { id: "store-p", slug: "prov", status: "provisioning" },
    };
    const p1 = await fetch(`${baseUrl}/api/public/ping`, { headers: { "x-store-host": "prov.test.satio.website" } });
    expect(p1.status).toBe(404);
    expect(getCachedStoreByHost("prov.test.satio.website")).toBeNull();

    setCachedStoreByHost("ttl.test.satio.website", { id: "store-a", slug: "alpha", status: "active" }, 1_000);
    expect(getCachedStoreByHost("ttl.test.satio.website", 30_999)?.id).toBe("store-a");
    expect(getCachedStoreByHost("ttl.test.satio.website", 31_000)).toBeNull();

    // Concurrent invalidation during an in-flight lookup must prevent stale write-back.
    const epoch = getStoreHostCacheEpoch();
    invalidateStoreHostCache("store-a");
    setCachedStoreByHost("stale.test.satio.website", { id: "store-a", slug: "alpha", status: "active" }, 1_000, epoch);
    expect(getCachedStoreByHost("stale.test.satio.website", 1_001)).toBeNull();
  });

  it("runs plan state and primary domain lookup concurrently and sets Cache-Control on 200", async () => {
    const res = await fetch(`${baseUrl}/api/public/store-by-host?host=alpha.test.satio.website`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=15, stale-while-revalidate=30");
    expect(await readJson(res)).toEqual({
      id: "store-a",
      slug: "alpha",
      status: "active",
      paused: false,
      pause_reason: null,
      primary_origin: "https://alpha.satio.website",
      hero_image_url: "https://cdn.example/hero.webp",
    });

    const firstEndIdx = Math.min(
      mocks.planCallOrder.indexOf("plan:end"),
      mocks.planCallOrder.indexOf("primary:end"),
    );
    expect(mocks.planCallOrder.indexOf("plan:start")).toBeLessThan(firstEndIdx);
    expect(mocks.planCallOrder.indexOf("primary:start")).toBeLessThan(firstEndIdx);

    mocks.bannerRow = null;
    const featuredRes = await fetch(`${baseUrl}/api/public/store-by-host?host=alpha.test.satio.website`);
    expect(featuredRes.status).toBe(200);
    expect((await readJson(featuredRes)).hero_image_url).toBe("https://cdn.example/first.webp");

    mocks.domainRow = null;
    const miss = await fetch(`${baseUrl}/api/public/store-by-host?host=missing.test.satio.website`);
    expect(miss.status).toBe(404);
    expect(miss.headers.get("cache-control")).toBeNull();
  });
});
