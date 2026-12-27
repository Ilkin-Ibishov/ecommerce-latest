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

    const stack = (productsPublicRouter as unknown as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: () => void) => unknown }> } }> }).stack;
    const layer = stack.find((l) => l.route?.path === "/products/prices" && l.route.methods.post)!;
    let status = 200;
    let body: Record<string, unknown> = {};
    const req = { method: "POST", body: { product_ids: ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"] }, params: {}, query: {}, headers: {} };
    const res = { status(c: number) { status = c; return this; }, json(b: Record<string, unknown>) { body = b; return this; } };
    for (const h of layer.route!.stack) {
      await h.handle(req, res, () => {});
    }
    expect(status).toBe(200);
    expect(body).not.toHaveProperty("00000000-0000-4000-8000-000000000001");
    expect(body).toHaveProperty("00000000-0000-4000-8000-000000000002");
    expect((body["00000000-0000-4000-8000-000000000002"] as { variants: Record<string, { price: number }> }).variants).toMatchObject({
      v1: { price: 19.99 },
    });
  });
});
