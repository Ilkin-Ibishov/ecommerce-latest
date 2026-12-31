import { describe, it, expect, vi, beforeEach } from "vitest";
import { withStoreEq } from "./helpers/store-scope-mock";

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

beforeEach(() => vi.clearAllMocks());

async function invokePrices(productIds: string[]) {
  const stack = (productsPublicRouter as unknown as {
    stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: () => void) => unknown }> } }>;
  }).stack;
  const layer = stack.find((l) => l.route?.path === "/products/prices" && l.route.methods.post)!;
  let status = 200;
  let body: Record<string, unknown> = {};
  const req = { method: "POST", body: { product_ids: productIds }, params: {}, query: {}, headers: {}, store: { id: "00000000-0000-4000-8000-000000000001" }, log: { error: vi.fn() } };
  const res = { status(c: number) { status = c; return this; }, json(b: Record<string, unknown>) { body = b; return this; } };
  for (const h of layer.route!.stack) {
    await h.handle(req, res, () => {});
  }
  return { status, body };
}

describe("SF-02 API: POST /api/products/prices", () => {
  it("omits products with price <= 0", async () => {
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "products") {
          return {
            select: () => withStoreEq({
              // #658: only active products get a price.
              in: () => ({ eq: async () => ({
                data: [
                  { id: "00000000-0000-4000-8000-000000000001", price: 0, stock: 5, slug: "z", product_variants: [{ id: "v0", price: 0, is_default: true }] },
                  { id: "00000000-0000-4000-8000-000000000002", price: 19.99, stock: 5, slug: "ok", product_variants: [{ id: "v1", price: 19.99, is_default: true }] },
                ],
              }) }),
            }),
          };
        }
        return { select: () => withStoreEq({ in: async () => ({ data: [] }) }) };
      },
    };

    const { status, body } = await invokePrices([
      "00000000-0000-4000-8000-000000000001",
      "00000000-0000-4000-8000-000000000002",
    ]);
    expect(status).toBe(200);
    expect(body).not.toHaveProperty("00000000-0000-4000-8000-000000000001");
    expect(body).toHaveProperty("00000000-0000-4000-8000-000000000002");
    expect((body["00000000-0000-4000-8000-000000000002"] as { variants: Record<string, { price: number }> }).variants).toMatchObject({
      v1: { price: 19.99 },
    });
  });

  it("fails closed to 0 for missing tracked availability and null for untracked variants (H2)", async () => {
    const pid = "00000000-0000-4000-8000-000000000003";
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "products") {
          return {
            select: () => withStoreEq({
              in: () => ({ eq: async () => ({
                data: [
                  {
                    id: pid,
                    price: 20,
                    stock: 5,
                    slug: "mixed",
                    product_variants: [
                      { id: "v-tracked-missing", price: 20, is_default: true, track_stock: true },
                      { id: "v-service", price: 10, is_default: false, track_stock: false },
                    ],
                  },
                ],
                error: null,
              }) }),
            }),
          };
        }
        return { select: () => withStoreEq({ in: async () => ({ data: [], error: null }) }) };
      },
    };

    const { status, body } = await invokePrices([pid]);
    expect(status).toBe(200);
    expect((body[pid] as { variants: Record<string, { price: number; available: number | null }> }).variants).toEqual({
      "v-tracked-missing": { price: 20, available: 0 },
      "v-service": { price: 10, available: null },
    });
  });

  it("returns 500 when availability query errors (H2)", async () => {
    const pid = "00000000-0000-4000-8000-000000000004";
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "products") {
          return {
            select: () => withStoreEq({
              in: () => ({ eq: async () => ({
                data: [{ id: pid, price: 20, stock: 5, slug: "p", product_variants: [{ id: "v1", price: 20, is_default: true, track_stock: true }] }],
                error: null,
              }) }),
            }),
          };
        }
        return { select: () => withStoreEq({ in: async () => ({ data: null, error: { message: "avail down" } }) }) };
      },
    };

    const { status } = await invokePrices([pid]);
    expect(status).toBe(500);
  });

  it("keeps product when default variant is 0 but another variant has a valid price (H4)", async () => {
    const pid = "00000000-0000-4000-8000-000000000005";
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "products") {
          return {
            select: () => withStoreEq({
              in: () => ({ eq: async () => ({
                data: [{
                  id: pid,
                  price: 0,
                  stock: 5,
                  slug: "gift",
                  product_variants: [
                    { id: "v-free", price: 0, is_default: true, track_stock: false },
                    { id: "v-paid", price: 35, is_default: false, track_stock: true },
                  ],
                }],
                error: null,
              }) }),
            }),
          };
        }
        return {
          select: () => withStoreEq({
            in: async () => ({ data: [{ variant_id: "v-paid", product_id: pid, available_quantity: 4 }], error: null }),
          }),
        };
      },
    };

    const { status, body } = await invokePrices([pid]);
    expect(status).toBe(200);
    expect(body[pid]).toMatchObject({
      price: 0,
      slug: "gift",
      variants: { "v-paid": { price: 35, available: 4 } },
    });
  });

  it("excludes archived variants from POST /api/products/prices (Phase 4)", async () => {
    const pid = "00000000-0000-4000-8000-000000000006";
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "products") {
          return {
            select: () => withStoreEq({
              in: () => ({ eq: async () => ({
                data: [{
                  id: pid,
                  price: 25,
                  stock: 5,
                  slug: "teddy",
                  product_variants: [
                    { id: "v-active", price: 25, is_default: true, track_stock: true, archived_at: null },
                    { id: "v-arch", price: 99, is_default: false, track_stock: true, archived_at: "2026-12-27T00:00:00Z" },
                  ],
                }],
                error: null,
              }) }),
            }),
          };
        }
        return {
          select: () => withStoreEq({
            in: async () => ({ data: [{ variant_id: "v-active", product_id: pid, available_quantity: 5 }], error: null }),
          }),
        };
      },
    };
    const { status, body } = await invokePrices([pid]);
    expect(status).toBe(200);
    expect((body[pid] as { variants: Record<string, unknown> }).variants).toEqual({
      "v-active": { price: 25, available: 5 },
    });
  });

  it("omits product when all variants are archived (H4)", async () => {
    const pid = "00000000-0000-4000-8000-000000000007";
    mocks.mockAdmin = {
      from: (table: string) => {
        if (table === "products") {
          return {
            select: () => withStoreEq({
              in: () => ({ eq: async () => ({
                data: [{
                  id: pid,
                  price: 25,
                  stock: 5,
                  slug: "all-arch",
                  product_variants: [
                    { id: "v-arch", price: 25, is_default: true, track_stock: true, archived_at: "2026-12-27T00:00:00Z" },
                  ],
                }],
                error: null,
              }) }),
            }),
          };
        }
        return { select: () => withStoreEq({ in: async () => ({ data: [], error: null }) }) };
      },
    };
    const { status, body } = await invokePrices([pid]);
    expect(status).toBe(200);
    expect(body).not.toHaveProperty(pid);
  });
});
