import { withStoreEq } from "./helpers/store-scope-mock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
}));

vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: () => mocks.mockAdmin,
}));
vi.mock("../../src/middlewares/platformStatus", () => ({
  platformStatus: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import productsPublicRouter from "../../src/routes/products";

interface RouteLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ handle: (req: Request, res: Response, next: () => void) => unknown }>;
  };
}

async function invokeBrands(query: Record<string, string> = {}) {
  const stack = (productsPublicRouter as unknown as { stack: RouteLayer[] }).stack ?? [];
  const layer = stack.find((l) => l.route?.path === "/products/brands" && l.route.methods.get);
  if (!layer?.route) throw new Error("GET /products/brands missing");
  let status = 200;
  let body: unknown;
  let sent = false;
  const req = {
    method: "GET",
    query,
    params: {},
    headers: {},
    store: { id: "00000000-0000-4000-8000-000000000001" },
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  } as unknown as Request;
  const res = {
    status(c: number) { status = c; return this; },
    json(p: unknown) { body = p; sent = true; return this; },
  } as unknown as Response;
  for (const h of layer.route.stack) {
    if (sent) break;
    let nextCalled = false;
    await h.handle(req, res, () => { nextCalled = true; });
    if (!nextCalled && !sent) break;
  }
  return { status, body };
}

beforeEach(() => vi.clearAllMocks());

describe("SF-07: GET /api/products/brands bounded distinct brands", () => {
  it("returns sorted distinct non-empty brands and applies a bounded .limit()", async () => {
    const limitSpy = vi.fn(async () => ({
      data: [
        { brand: "Sony" },
        { brand: "Apple" },
        { brand: "Apple" },
        { brand: "  " },
        { brand: null },
        { brand: "Samsung" },
      ],
      error: null,
    }));
    const gtSpy = vi.fn(() => ({ order: () => ({ limit: limitSpy }) }));

    mocks.mockAdmin = {
      from: () => ({
        select: () => withStoreEq({
          not: () => ({
            neq: () => ({ eq: () => ({ gt: gtSpy }) }),
          }),
        }),
      }),
    };

    const res = await invokeBrands();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ brands: ["Apple", "Samsung", "Sony"] });
    expect(gtSpy).toHaveBeenCalledWith("price", 0);
    expect(limitSpy).toHaveBeenCalledWith(1000);
  });

  it("caps returned distinct brands to requested limit", async () => {
    mocks.mockAdmin = {
      from: () => ({
        select: () => withStoreEq({
          not: () => ({
            neq: () => ({ eq: () => ({
              gt: () => ({
                order: () => ({
                  limit: async () => ({
                    data: [{ brand: "A" }, { brand: "B" }, { brand: "C" }],
                    error: null,
                  }),
                }),
              }),
            }) }),
          }),
        }),
      }),
    };

    const res = await invokeBrands({ limit: "2" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ brands: ["A", "B"] });
  });

  it("returns 500 when Supabase query fails", async () => {
    mocks.mockAdmin = {
      from: () => ({
        select: () => withStoreEq({
          not: () => ({
            neq: () => ({ eq: () => ({
              gt: () => ({
                order: () => ({
                  limit: async () => ({
                    data: null,
                    error: { message: "db error" },
                  }),
                }),
              }),
            }) }),
          }),
        }),
      }),
    };

    const res = await invokeBrands();
    expect(res.status).toBe(500);
    expect(res.body).toHaveProperty("error");
  });
});
