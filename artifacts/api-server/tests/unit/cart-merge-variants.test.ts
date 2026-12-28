import { describe, it, expect, vi, beforeEach } from "vitest";
import { mergeGuestCart, MAX_QUANTITY } from "../../src/lib/cart-merge";

const mocks = vi.hoisted(() => ({
  mockAdmin: null as unknown,
}));

vi.mock("../../src/lib/store-db", () => ({
  storeDb: () => mocks.mockAdmin,
}));
vi.mock("../../src/middlewares/requireUser", () => ({
  requireUser: (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.authUser = { id: "user-1" };
    next();
  },
}));
vi.mock("../../src/middlewares/validate", () => ({
  validate: () => (req: Record<string, unknown>, _res: unknown, next: () => void) => {
    req.validatedBody = req.body;
    next();
  },
}));

import cartRouter from "../../src/routes/cart";

beforeEach(() => vi.clearAllMocks());

describe("mergeGuestCart with variants (#754 Phase 3)", () => {
  it("keeps distinct variants of the same product as separate lines", () => {
    const res = mergeGuestCart(
      [{ product_id: "teddy", variant_id: "v-30", quantity: 2 }],
      [{ product_id: "teddy", variant_id: "v-50", quantity: 1 }],
    );
    expect(res.mergedCart).toEqual([
      { product_id: "teddy", variant_id: "v-30", quantity: 2 },
      { product_id: "teddy", variant_id: "v-50", quantity: 1 },
    ]);
  });

  it("adds quantities for matching product+variant and caps at MAX_QUANTITY", () => {
    const res = mergeGuestCart(
      [{ product_id: "teddy", variant_id: "v-30", quantity: 60 }],
      [{ product_id: "teddy", variant_id: "v-30", quantity: 55 }],
    );
    expect(res.mergedCart).toEqual([
      { product_id: "teddy", variant_id: "v-30", quantity: MAX_QUANTITY },
    ]);
  });

  it("sums duplicate rows inside userCart instead of overwriting (C3)", () => {
    const res = mergeGuestCart(
      [
        { product_id: "teddy", variant_id: "v-30", quantity: 2 },
        { product_id: "teddy", variant_id: "v-30", quantity: 3 },
      ],
      [{ product_id: "teddy", variant_id: "v-30", quantity: 1 }],
    );
    expect(res.mergedCart).toEqual([
      { product_id: "teddy", variant_id: "v-30", quantity: 6 },
    ]);
  });
});

describe("POST /cart/merge error safety (C3)", () => {
  async function invokeMerge() {
    const stack = (cartRouter as unknown as {
      stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: () => void) => unknown }> } }>;
    }).stack;
    const layer = stack.find((l) => l.route?.path === "/cart/merge" && l.route.methods.post)!;
    let status = 200;
    let body: unknown = null;
    const req = { method: "POST", body: { session_id: "sess-1" }, params: {}, query: {}, headers: {}, log: { error: vi.fn() } };
    const res = {
      status(c: number) { status = c; return this; },
      json(b: unknown) { body = b; return this; },
    };
    for (const h of layer.route!.stack) {
      let calledNext = false;
      await h.handle(req, res, () => { calledNext = true; });
      if (!calledNext && h !== layer.route!.stack[layer.route!.stack.length - 1]) break;
    }
    return { status, body };
  }

  it("does not delete guest cart when insert fails", async () => {
    const deleted = vi.fn();
    let selectCount = 0;
    mocks.mockAdmin = {
      from: () => ({
        select: () => {
          selectCount += 1;
          if (selectCount === 1) {
            return {
              eq: () => ({
                is: async () => ({
                  data: [{ id: "g1", product_id: "teddy", variant_id: "v-50", quantity: 1 }],
                  error: null,
                }),
              }),
            };
          }
          return { eq: async () => ({ data: [], error: null }) };
        },
        insert: async () => ({ error: { message: "insert failed", code: "23505" } }),
        update: () => ({ eq: async () => ({ error: null }) }),
        delete: () => ({ eq: () => ({ is: async () => { deleted(); return { error: null }; } }) }),
      }),
    };

    const { status } = await invokeMerge();
    expect(status).toBeGreaterThanOrEqual(400);
    expect(deleted).not.toHaveBeenCalled();
  });

  it("does not delete guest cart when update fails", async () => {
    const deleted = vi.fn();
    let selectCount = 0;
    mocks.mockAdmin = {
      from: () => ({
        select: () => {
          selectCount += 1;
          if (selectCount === 1) {
            return {
              eq: () => ({
                is: async () => ({
                  data: [{ id: "g1", product_id: "teddy", variant_id: "v-30", quantity: 1 }],
                  error: null,
                }),
              }),
            };
          }
          return {
            eq: async () => ({
              data: [{ id: "u1", product_id: "teddy", variant_id: "v-30", quantity: 2 }],
              error: null,
            }),
          };
        },
        insert: async () => ({ error: null }),
        update: () => ({ eq: async () => ({ error: { message: "update failed" } }) }),
        delete: () => ({ eq: () => ({ is: async () => { deleted(); return { error: null }; } }) }),
      }),
    };

    const { status } = await invokeMerge();
    expect(status).toBeGreaterThanOrEqual(400);
    expect(deleted).not.toHaveBeenCalled();
  });
});
